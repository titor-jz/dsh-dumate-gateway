/**
 * Failure classification: the codes the harness retry policy understands.
 *
 * `UNKNOWN_MODEL` and `AUTH` sit outside DEFAULT_RETRYABLE_CODES, while
 * `SERVER` and `RATE_LIMIT` are retried. A model the catalog advertises but no
 * distributor serves must therefore not be reported as `SERVER`, or every
 * attempt burns five retries before it fails.
 */
import assert from 'node:assert/strict'
import { failureFromResponse, GatewayError, llmFailure } from '../src/failure.js'

{
  // Real 502 body from the Baidu distributor for a catalogued-but-unrouted model.
  const body = JSON.stringify({
    error: {
      message: 'Post "http://tp.sdns.baidu.com/v1/chat/completions": 后端服务返回非2xx状态码. Backend response status code[503]: backend error. {"error":{"code":"model_not_found","message":"No available channel for model gpt-6-sol under group OpenAI (distributor) (request id: 202612041302026786972248268d9d6fuFhLm5g)","type":"new_api_error"}}',
      type: 'upstream_error',
      code: 'SERVER',
    },
  })
  const failure = failureFromResponse(502, body)
  assert.equal(failure.code, 'UNKNOWN_MODEL')
  assert.equal(failure.status, 502)
  assert.ok(failure.message.includes('model_not_found'))
}

{
  // A plain 503 stays retryable as SERVER.
  const failure = failureFromResponse(503, '{"error":{"message":"backend unavailable","type":"upstream_error","code":"SERVER"}}')
  assert.equal(failure.code, 'SERVER')
}

{
  // The distributor's own 5xx wording, without the wrapped JSON.
  const failure = failureFromResponse(502, 'No available channel for model glm-54 under group Zhipu (distributor)')
  assert.equal(failure.code, 'UNKNOWN_MODEL')
}

{
  // Rate limiting stays retryable.
  const failure = failureFromResponse(429, '{"error":{"message":"user_rate_limit_exceeded. 用户级限流","type":"upstream_error","code":"RATE_LIMIT"}}')
  assert.equal(failure.code, 'RATE_LIMIT')
}

{
  // DuMate's own unknown-model shape.
  const failure = failureFromResponse(404, '{"error":{"code":"invalid_model","message":"model `x` does not exist.","type":"invalid_request_error"}}')
  assert.equal(failure.code, 'UNKNOWN_MODEL')
}

{
  assert.equal(failureFromResponse(401, '{"error":{"code":"unauthorized","message":"nope"}}').code, 'AUTH')
  assert.equal(failureFromResponse(400, 'not json at all').code, 'INVALID_REQUEST')
  assert.equal(failureFromResponse(418, '{"error":{"message":"tea"}}').code, 'HTTP_418')
  assert.equal(failureFromResponse(404, '').code, 'UNKNOWN_MODEL')
}

{
  const error = new GatewayError(llmFailure('UNKNOWN_MODEL', 'gone', 502))
  assert.ok(error instanceof Error)
  assert.equal(error.failure.code, 'UNKNOWN_MODEL')
}

console.log('failure classification ok')
