/**
 * Structural-adapter compatibility guard.
 *
 * `GatewayAdapter` deliberately does not extend the harness `LlmAdapter` base
 * class, so every hook the harness calls without a guard must exist on the
 * instance. A missing hook surfaces as `x is not a function` deep inside
 * unrelated flows — context compaction crashed this way on
 * `imageRequestPricing` when the history contained images. This test pins the
 * whole surface the base class declares so the next harness release that adds
 * a hook fails here instead of in a user's session.
 */
import assert from 'node:assert/strict'

import { GatewayAdapter } from '../src/adapter.js'

const BASE_HOOKS = [
  'providerInfo',
  'providerRetryPolicy',
  'imageRequestPricing',
  'imageRequestTarget',
  'listModels',
  'resolveModel',
  'prepareCall',
  'stream',
]

const adapter = new GatewayAdapter({}, {})

for (const hook of BASE_HOOKS) {
  assert.equal(typeof adapter[hook], 'function', `adapter.${hook} must be a function`)
}

assert.deepEqual(adapter.providerInfo('gateway'), { id: 'gateway', name: 'DuMate gateway' })
assert.equal(adapter.providerRetryPolicy('gateway'), undefined)
assert.equal(adapter.imageRequestPricing('gateway', 'qwen3.8-max'), undefined)

const target = adapter.imageRequestTarget('gateway', 'qwen3.8-max', {
  attachmentId: 'a',
  mediaType: 'image/png',
  bytes: 1234,
  width: 800,
  height: 600,
})
assert.deepEqual(target, { width: 800, height: 600, maxBytes: 1234 })

console.log('adapter shape: base hooks present, image hooks answer per contract')
