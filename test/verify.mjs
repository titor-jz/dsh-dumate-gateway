// Model verification: the sweep, its inconclusive rule, and the panel route.
//
// Nothing here spends quota. `verifyModels` takes an injected `stream`, and the
// route takes injected `catalog`/`verify`, so every verdict — including a whole
// upstream going down mid-run — is a fixture.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { GatewayError, llmFailure } from '../src/failure.js'
import { createVerifyHandler, VERIFY_PATH } from '../src/host/verify-route.js'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dumate-verify-'))
process.env.DSH_HOME = dir

const verify = await import('../src/upstream/verify.js')
assert.equal(VERIFY_PATH, '/api/dumate-gateway/verify')

// A fresh home has no verdicts, so nothing is hidden and nothing is trusted yet.
assert.deepEqual(verify.loadVerified(), { at: null, inconclusive: false, models: {} })
assert.deepEqual([...verify.knownBadIds()], [])
assert.deepEqual(verify.verifiedOkIds(), [])

// ----------------------------------------------------------- a clean sweep
/** @type {string[]} */
const seen = []
const stream = async function* ({ model }) {
  seen.push(model)
  if (model === 'dead-model') throw new GatewayError(llmFailure('UNKNOWN_MODEL', 'No available channel for model dead-model', 502))
  if (model === 'limited-model') throw new GatewayError(llmFailure('RATE_LIMIT', 'user_rate_limit_exceeded. 用户级限流', 429))
  yield { kind: 'text', text: 'ok' }
  yield { kind: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
  yield { kind: 'finish', reason: { kind: 'stop' } }
}

const catalog = { baseURL: 'http://127.0.0.1:1/v1', apiKey: 'nokey' }
const models = ['good-model', 'dead-model', 'limited-model']
const progress = []
const run = await verify.verifyModels({
  catalog,
  models,
  stream,
  concurrency: 2,
  onResult: (row, done, total) => progress.push([row.id, row.ok, done, total]),
})

assert.equal(seen.length, 3, 'every listed id is probed exactly once')
assert.deepEqual([...new Set(seen)].sort(), [...models].sort())
assert.equal(run.ok, 1)
assert.equal(run.failed, 2)
assert.equal(run.inconclusive, false, 'a mixed run is conclusive')
assert.equal(run.models['good-model'].ok, true)
assert.ok(run.models['good-model'].ms >= 0)
assert.equal(run.models['dead-model'].ok, false)
assert.equal(run.models['dead-model'].code, 'UNKNOWN_MODEL')
assert.match(run.models['dead-model'].message, /No available channel/)
assert.equal(run.models['limited-model'].code, 'RATE_LIMIT', 'a rate limit is a model verdict, not an outage')
assert.equal(progress.length, 3)
assert.equal(progress[progress.length - 1][2], 3, 'progress counts up to the total')

// Storing a conclusive run merges verdicts and keeps ids from earlier runs.
const stored = verify.storeRun(run)
assert.equal(stored.inconclusive, false)
assert.deepEqual(Object.keys(stored.models).sort(), [...models].sort())
assert.deepEqual([...verify.knownBadIds()].sort(), ['dead-model', 'limited-model'])
assert.deepEqual(verify.verifiedOkIds(), ['good-model'])

// ------------------------------------------ an outage proves nothing
const downStream = async function* () {
  throw new GatewayError(llmFailure('TRANSPORT', 'Could not reach http://127.0.0.1:1/v1: fetch failed'))
}
const outage = await verify.verifyModels({ catalog, models, stream: downStream })
assert.equal(outage.ok, 0)
assert.equal(outage.inconclusive, true, 'every probe dying on transport means the upstream was down')

const afterOutage = verify.storeRun(outage)
assert.equal(afterOutage.inconclusive, true)
assert.deepEqual(Object.keys(afterOutage.models).sort(), [...models].sort(),
  'an inconclusive run keeps the previous verdicts instead of wiping them')
assert.deepEqual([...verify.knownBadIds()], [], 'nothing is hidden while the last run was inconclusive')

// A mixed outage — one model answers while the rest die — is still conclusive.
const flaky = async function* ({ model }) {
  if (model === 'good-model') {
    yield { kind: 'finish', reason: { kind: 'stop' } }
    return
  }
  throw new GatewayError(llmFailure('SERVER', 'backend unavailable'))
}
const mixed = await verify.verifyModels({ catalog, models, stream: flaky })
assert.equal(mixed.inconclusive, false, 'one survivor means the upstream was up')
assert.equal(mixed.ok, 1)

// Clearing forgets every verdict and un-hides the catalog again.
verify.clearVerified()
assert.deepEqual(verify.loadVerified(), { at: null, inconclusive: false, models: {} })
assert.deepEqual([...verify.knownBadIds()], [])

// ------------------------------------------------------------- the route
const catalogRows = models.map(id => ({ id, name: id }))
let catalogCalls = 0
const readCatalog = async options => {
  catalogCalls += 1
  assert.equal(options.mode, 'curated', 'verification probes what the picker shows')
  return { baseURL: catalog.baseURL, apiKey: catalog.apiKey, models: catalogRows }
}
let finished = 0
const handle = createVerifyHandler({
  catalog: readCatalog,
  modelsExclude: [],
  verify: async options => {
    const rows = options.models.map((id, index) => ({
      id,
      ok: id !== 'dead-model',
      at: new Date().toISOString(),
      ms: index,
      ...(id === 'dead-model' ? { code: 'UNKNOWN_MODEL', message: 'no channel' } : {}),
    }))
    for (const [index, row] of rows.entries()) options.onResult?.(row, index + 1, rows.length)
    return { at: new Date().toISOString(), inconclusive: false, models: Object.fromEntries(rows.map(({ id, ...rest }) => [id, rest])), ok: 2, failed: 1 }
  },
  onFinished: () => { finished += 1 },
})

const get = () => handle({ method: 'GET' })
const post = body => handle({ method: 'POST', json: async () => body })

const before = await (await get()).json()
assert.equal(before.ok, true)
assert.equal(before.running, false)
assert.equal(before.at, null)
assert.deepEqual(before.models, {})

const started = await post({ action: 'start' })
assert.equal(started.status, 202, 'the sweep runs in the background, so the press returns at once')
const startedBody = await started.json()
assert.equal(startedBody.ok, true)
assert.equal(startedBody.total, 3)
assert.equal(catalogCalls, 1)

// Poll until the injected sweep settles; it is synchronous work on a promise.
let after = null
for (let attempt = 0; attempt < 50; attempt += 1) {
  const body = await (await get()).json()
  if (body.running === false && body.at !== null) { after = body; break }
  await new Promise(resolve => setTimeout(resolve, 10))
}
assert.ok(after !== null, 'the run settles and GET reports its verdicts')
assert.equal(after.inconclusive, false)
assert.equal(after.models['dead-model'].ok, false)
assert.equal(after.models['dead-model'].code, 'UNKNOWN_MODEL')
assert.equal(after.models['good-model'].ok, true)
assert.equal(finished, 1, 'the host is told once, so the picker re-reads listModels')

// Clearing through the route empties the store the panel reads.
const cleared = await (await post({ action: 'clear' })).json()
assert.equal(cleared.cleared, true)
assert.deepEqual((await (await get()).json()).models, {})

// A bare POST means "verify now", and an unknown action is a 400 not a run.
const bare = await post(undefined)
assert.equal(bare.status, 202)
const unknown = await (await post({ action: 'explode' })).json()
assert.equal(unknown.ok, false)
assert.equal(unknown.error, 'unknown_action')
assert.equal((await handle({ method: 'DELETE' })).status, 405)

// No catalog at all is a 503 with a sentence, not a thrown stack.
const noCatalog = createVerifyHandler({
  catalog: async () => { throw new Error('no state file') },
  verify: async () => { throw new Error('must not run') },
})
const missing = await noCatalog({ method: 'POST', json: async () => ({ action: 'start' }) })
assert.equal(missing.status, 503)
const missingBody = await missing.json()
assert.equal(missingBody.error, 'upstream_unavailable')
assert.match(missingBody.message, /Start the DuMate app/)

// An empty catalog has nothing to probe.
const emptyCatalog = createVerifyHandler({
  catalog: async () => ({ baseURL: catalog.baseURL, models: [] }),
  verify: async () => { throw new Error('must not run') },
})
assert.equal((await emptyCatalog({ method: 'POST', json: async () => ({}) })).status, 503)

console.log('verify: sweep, inconclusive rule and route ok')
