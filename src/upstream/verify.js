// Model verification: a person presses "Verify", the gateway asks every listed
// model for a handful of tokens, and remembers which ones answered.
//
// Why this exists: DuMate's catalog is a static file, and it advertises models
// the distributor behind it has no channel for (`model_not_found` / "No
// available channel for model X"), plus models that are user-rate-limited at the
// moment. The catalog cannot tell those apart, so the picker shows rows that
// fail the instant they are selected.
//
// Two rules keep it honest:
//   * it is manual. Nothing here runs on a timer, and a verification run is a
//     real spend (one short completion per model), so it needs a human press.
//   * an infrastructure-wide failure records nothing. If every probe dies with a
//     transport/auth/server error, the upstream was down — that says nothing
//     about any individual model, so the result is marked inconclusive and the
//     picker keeps showing everything.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { GatewayError } from '../failure.js'
import { streamChatCompletion } from './openai-client.js'

/** The whole probe. Deliberately tiny: this spends real quota per model. */
const PROBE_PROMPT = 'ping'
const PROBE_MAX_TOKENS = 8
const PROBE_TIMEOUT_MS = 30000

/** Failures that say "the upstream was down", not "this model does not work". */
const INCONCLUSIVE_CODES = new Set(['TRANSPORT', 'AUTH', 'SERVER', 'DISCOVERY_FAILED', 'ABORTED', 'TIMEOUT'])

function dataDir() {
  const home = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
  return path.join(home, 'dumate-gateway')
}

function stateFile() {
  return path.join(dataDir(), 'verified.json')
}

/** @returns {{at: string | null, inconclusive: boolean, models: Record<string, VerifiedRow>}} */
export function loadVerified() {
  const empty = { at: null, inconclusive: false, models: {} }
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    return {
      at: typeof parsed?.at === 'string' ? parsed.at : null,
      inconclusive: parsed?.inconclusive === true,
      models: parsed?.models !== null && typeof parsed.models === 'object' ? parsed.models : {},
    }
  } catch {
    return empty
  }
}

/**
 * @param {{at: string | null, inconclusive: boolean, models: Record<string, VerifiedRow>}} state
 */
export function saveVerified(state) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true })
    fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2))
  } catch {
    // A read-only home costs the persisted copy, never the run itself.
  }
}

export function clearVerified() {
  const empty = { at: null, inconclusive: false, models: {} }
  saveVerified(empty)
  return empty
}

/** Ids whose last probe succeeded. Empty until somebody verifies. */
export function verifiedOkIds() {
  const state = loadVerified()
  if (state.inconclusive === true) return []
  return Object.keys(state.models).filter(id => state.models[id]?.ok === true)
}

/**
 * Ids whose last probe failed with a model-specific verdict.
 *
 * An inconclusive run (everything died with a transport/auth/server error)
 * proves nothing about any model, so it contributes no bad ids: the picker
 * keeps showing the full catalog instead of going empty because DuMate was off.
 */
export function knownBadIds() {
  const state = loadVerified()
  if (state.inconclusive === true) return new Set()
  return new Set(Object.keys(state.models).filter(id => state.models[id]?.ok === false))
}

/**
 * One verdict per model, in catalog order.
 *
 * @typedef {{ok: boolean, at: string, ms: number, code?: string, message?: string}} VerifiedRow
 *
 * @param {object} options
 * @param {{baseURL: string, apiKey?: string | null}} options.catalog
 * @param {readonly string[]} options.models - ids to probe.
 * @param {typeof streamChatCompletion} [options.stream]
 * @param {number} [options.concurrency] - probes in flight; two keeps the run
 *   short without looking like a load test to the account behind it.
 * @param {(row: VerifiedRow & {id: string}, done: number, total: number) => void} [options.onResult]
 * @param {AbortSignal} [options.signal]
 * @returns {Promise<{at: string, inconclusive: boolean, models: Record<string, VerifiedRow>, ok: number, failed: number}>}
 */
export async function verifyModels({
  catalog,
  models,
  stream = streamChatCompletion,
  concurrency = 2,
  onResult = null,
  signal,
}) {
  const ids = models.filter(id => typeof id === 'string' && id !== '')
  const rows = /** @type {Record<string, VerifiedRow>} */ ({})
  let done = 0
  let next = 0

  async function worker() {
    while (next < ids.length) {
      if (signal?.aborted === true) return
      const id = ids[next++]
      const row = await probeOne({ id, catalog, stream, signal })
      rows[id] = row
      done += 1
      try {
        onResult?.({ id, ...row }, done, ids.length)
      } catch {
        // Progress reporting is a courtesy; a throwing listener must not end the run.
      }
    }
  }

  const lanes = Math.max(1, Math.min(concurrency, ids.length || 1))
  await Promise.all(Array.from({ length: lanes }, () => worker()))

  const results = Object.values(rows)
  const failed = results.filter(row => row.ok !== true)
  // All-failed with only infrastructure codes means the run proves nothing.
  const inconclusive = results.length > 0
    && results.every(row => row.ok !== true)
    && failed.every(row => INCONCLUSIVE_CODES.has(row.code ?? ''))

  return { at: new Date().toISOString(), inconclusive, models: rows, ok: results.length - failed.length, failed: failed.length }
}

/**
 * Merge one run into the stored state and persist it.
 *
 * @param {Awaited<ReturnType<typeof verifyModels>>} run
 */
export function storeRun(run) {
  if (run.inconclusive === true) {
    // Keep the previous verdicts; only note that this run told us nothing.
    const previous = loadVerified()
    const merged = { ...previous, inconclusive: true, at: run.at }
    saveVerified(merged)
    return merged
  }
  const previous = loadVerified()
  const merged = {
    at: run.at,
    inconclusive: false,
    models: { ...previous.models, ...run.models },
  }
  saveVerified(merged)
  return merged
}

async function probeOne({ id, catalog, stream, signal }) {
  const startedAt = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  const onOuterAbort = () => controller.abort()
  signal?.addEventListener('abort', onOuterAbort, { once: true })

  try {
    for await (const event of stream({
      baseURL: catalog.baseURL,
      apiKey: catalog.apiKey ?? null,
      model: id,
      messages: [{ role: 'user', content: PROBE_PROMPT }],
      maxTokens: PROBE_MAX_TOKENS,
      signal: controller.signal,
      kind: 'verify',
    })) {
      // Reading to `finish` is what proves the model actually served a request;
      // the first token alone can still be followed by an error frame.
      if (event.kind === 'finish') break
    }
    return { ok: true, at: new Date().toISOString(), ms: Date.now() - startedAt }
  } catch (error) {
    const failure = error instanceof GatewayError
      ? error.failure
      : { code: 'UNKNOWN', message: error instanceof Error ? error.message : String(error) }
    return {
      ok: false,
      at: new Date().toISOString(),
      ms: Date.now() - startedAt,
      code: failure.code ?? 'UNKNOWN',
      message: String(failure.message ?? '').slice(0, 300),
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onOuterAbort)
  }
}
