// Same-origin route for the panel's "verify models" action.
//
//   GET  /api/dumate-gateway/verify   stored results + whether a run is in flight
//   POST /api/dumate-gateway/verify   start one run over the whole listed catalog
//
// The POST returns as soon as the run is underway, not when it finishes: a full
// sweep is tens of seconds, and the panel polls GET to watch progress. One run
// at a time, and it is always a person pressing a button — nothing here is on a
// timer, because each probe spends real quota.
import { readCatalog } from '../upstream/discovery.js'
import {
  clearVerified,
  loadVerified,
  saveVerified,
  storeRun,
  verifyModels,
} from '../upstream/verify.js'

export const VERIFY_PATH = '/api/dumate-gateway/verify'

/**
 * @param {object} [options]
 * @param {typeof readCatalog} [options.catalog]
 * @param {'curated' | 'all'} [options.modelsMode]
 * @param {readonly string[]} [options.modelsExclude]
 * @param {typeof verifyModels} [options.verify]
 * @param {number} [options.concurrency]
 * @param {{logger?: {info?: Function, warn?: Function}} | null} [options.logger]
 * @param {() => void} [options.onFinished] - announced once the sweep settles, so
 *   the host can re-publish its adapter topology and the picker re-reads.
 */
export function createVerifyHandler({
  catalog = readCatalog,
  modelsMode = 'curated',
  modelsExclude = [],
  verify = verifyModels,
  concurrency = 2,
  logger = null,
  onFinished = null,
} = {}) {
  /** In-flight state, shared across calls so GET can report progress. */
  let running = false
  let done = 0
  let total = 0
  let aborter = null

  return async function handleVerify(request) {
    if (request.method === 'GET') {
      const state = loadVerified()
      return json(200, {
        ok: true,
        running,
        ...(running ? { done, total } : {}),
        at: state.at,
        inconclusive: state.inconclusive,
        models: state.models,
      })
    }

    if (request.method === 'POST') {
      let action = 'start'
      try {
        const body = await request.json()
        if (typeof body?.action === 'string') action = body.action
      } catch {
        // A bare POST means "verify now".
      }

      if (action === 'clear') {
        clearVerified()
        return json(200, { ok: true, cleared: true })
      }
      if (action !== 'start') {
        return json(400, { ok: false, error: 'unknown_action', message: `Unknown verify action "${action}".` })
      }

      if (running) {
        return json(409, { ok: false, error: 'already_running', message: 'A verification run is already in progress.', done, total })
      }

      let snapshot
      try {
        // Same scope as the picker: curation hides rows by rule, so probing them
        // would spend quota on ids nobody can select. `models.mode: 'all'`
        // verifies all of them instead.
        snapshot = await catalog({ mode: modelsMode, exclude: modelsExclude })
      } catch (error) {
        return json(503, {
          ok: false,
          error: 'upstream_unavailable',
          message: 'No DuMate catalog was found. Start the DuMate app or headless mode first.',
          reason: error instanceof Error ? error.message : String(error),
        })
      }
      const models = (Array.isArray(snapshot?.models) ? snapshot.models : []).map(m => m.id).filter(Boolean)
      if (models.length === 0) {
        return json(503, { ok: false, error: 'no_models', message: 'The catalog lists no models to verify.' })
      }

      // Mark the run in-flight and clear the previous inconclusive flag so the
      // picker reflects this run, then hand the sweep to the background.
      running = true
      done = 0
      total = models.length
      aborter = new AbortController()
      const startedAt = Date.now()
      logger?.info?.(`[dumate-gateway] verifying ${models.length} models`)

      verify({
        catalog: { baseURL: snapshot.baseURL, apiKey: snapshot.apiKey ?? null },
        models,
        concurrency,
        signal: aborter.signal,
        onResult: row => {
          done += 1
          // Persist incrementally so a mid-run crash still leaves what passed.
          saveVerified(mergeInto(loadVerified(), row))
        },
      })
        .then(run => {
          storeRun(run)
          logger?.info?.(`[dumate-gateway] verified ${run.ok}/${models.length} models ok in ${Date.now() - startedAt} ms${run.inconclusive ? ' (inconclusive)' : ''}`)
        })
        .catch(error => {
          logger?.warn?.(`[dumate-gateway] verify failed: ${error instanceof Error ? error.message : String(error)}`)
        })
        .finally(() => {
          running = false
          aborter = null
          // Announce the new topology so the model picker re-reads `listModels`
          // and picks up the ids this run hid. Never fails the route.
          try {
            onFinished?.()
          } catch {
            // A throwing listener is the host's problem, not the run's.
          }
        })

      return json(202, { ok: true, started: true, total: models.length })
    }

    return json(405, { ok: false, error: 'method_not_allowed', message: 'Use GET to read results or POST to start a run.' })
  }
}

/** Fold one incremental result row into a stored-state object. */
function mergeInto(state, row) {
  const { id, ...rest } = row
  return {
    ...state,
    inconclusive: false,
    models: { ...state.models, [id]: rest },
  }
}

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}
