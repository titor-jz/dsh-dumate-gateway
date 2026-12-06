/**
 * Cloud upstream: the phone install path. No desktop app, no local proxy --
 * one pasted console cookie mints a short-lived gateway token.
 *
 * Nothing here hits the network: createCloudToken takes an injected fetchImpl,
 * and DSH_HOME points at a scratch directory, so the stored-cookie file never
 * lands in the real profile.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Before importing cloud.js: its dataDir() reads DSH_HOME lazily per call, but
// keeping the assignment first matches every other suite and stays correct if
// that ever changes.
process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dumate-cloud-'))

const {
  CLOUD_GATEWAY_BASE,
  CLOUD_CONSOLE_ORIGIN,
  CloudError,
  parseCookieString,
  cookieFingerprint,
  loadCookie,
  storedCookieNames,
  saveCookie,
  clearCookie,
  createCloudToken,
} = await import('../src/upstream/cloud.js')

assert.equal(CLOUD_GATEWAY_BASE, 'https://dumate-svc.baidu.com/gateway/apis/v1')
assert.equal(CLOUD_CONSOLE_ORIGIN, 'https://console.bce.baidu.com')

// ---------------------------------------------------------- cookie parsing
{
  const { cookie, names } = parseCookieString('  bce-sessionid=abc123;  BDUSS="quoted" ; STOKEN=xyz ')
  assert.equal(cookie, 'bce-sessionid=abc123; BDUSS=quoted; STOKEN=xyz',
    'whitespace collapsed, wrapping double quotes stripped, order preserved')
  assert.deepEqual(names, ['bce-sessionid', 'BDUSS', 'STOKEN'])
}
{
  // Garbage in, empty cookie out: no "=" means no pair.
  const { cookie, names } = parseCookieString('not a cookie header at all')
  assert.equal(cookie, '')
  assert.deepEqual(names, [])
}
{
  // Fingerprint is a sha256 prefix: stable, and never the value itself.
  const raw = 'bce-sessionid=abc123; BDUSS=xyz'
  assert.equal(cookieFingerprint(raw).length, 12)
  assert.equal(cookieFingerprint(raw), cookieFingerprint(raw))
  assert.notEqual(cookieFingerprint(raw), cookieFingerprint(raw + ' '))
  assert.ok(!cookieFingerprint(raw).includes('abc123'))
}

// ------------------------------------------------------------- cookie store
{
  // Fresh home: nothing stored.
  assert.equal(loadCookie(), null)
  assert.equal(storedCookieNames(), 0)

  // Missing the httpOnly session cookie is a bad paste, not a stored empty file.
  assert.throws(() => saveCookie('BDUSS=xyz; STOKEN=abc'),
    error => error instanceof CloudError && error.code === 'bad-cookie'
      && error.message.includes('bce-sessionid'))
  assert.throws(() => saveCookie(''),
    error => error instanceof CloudError && error.code === 'bad-cookie')

  const saved = saveCookie('bce-sessionid=abc123; BDUSS="xyz"; STOKEN=t1')
  assert.equal(saved.names, 3)
  assert.equal(saved.fingerprint, cookieFingerprint('bce-sessionid=abc123; BDUSS=xyz; STOKEN=t1'))
  assert.equal(loadCookie(), 'bce-sessionid=abc123; BDUSS=xyz; STOKEN=t1',
    'stored normalized: quotes stripped, single spaces')
  assert.equal(storedCookieNames(), 3)

  const file = path.join(process.env.DSH_HOME, 'dumate-gateway', 'cloud.json')
  assert.ok(fs.existsSync(file))
  const stat = fs.statSync(file)
  if (process.platform !== 'win32') {
    assert.equal(stat.mode & 0o777, 0o600, 'the cookie file is owner-only')
  }

  clearCookie()
  assert.equal(loadCookie(), null)
  assert.equal(storedCookieNames(), 0)
}

// --------------------------------------------------------------- token mint
/** @param {Partial<Response> & {status: number}} spec */
function fakeResponse(spec) {
  return {
    status: spec.status,
    headers: spec.headers ?? new Headers(),
    text: async () => spec.body ?? '',
  }
}

{
  // No cookie stored -> no-cookie, and fetch is never called.
  clearCookie()
  let calls = 0
  const cloud = createCloudToken({ fetchImpl: async () => { calls++; return fakeResponse({ status: 200 }) } })
  await assert.rejects(() => cloud.token(), error => error instanceof CloudError && error.code === 'no-cookie')
  assert.equal(calls, 0)
  assert.equal(cloud.peek(), null)
}

saveCookie('bce-sessionid=abc123; BDUSS=xyz')

{
  // Happy path: one GET with the right shape, token cached, single-flight on
  // concurrent callers.
  /** @type {{url: string, init: RequestInit}[]} */
  const calls = []
  let release
  const gate = new Promise(resolve => { release = resolve })
  const cloud = createCloudToken({
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      await gate
      return fakeResponse({
        status: 200,
        body: JSON.stringify({
          code: 0,
          result: { token: 'gw-token-1', expired_at: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString() },
        }),
      })
    },
  })

  const [a, b] = [cloud.token(), cloud.token()]
  release()
  assert.equal(await a, 'gw-token-1')
  assert.equal(await b, 'gw-token-1')
  assert.equal(calls.length, 1, 'concurrent callers share one in-flight exchange')

  const { url, init } = calls[0]
  assert.equal(url, 'https://console.bce.baidu.com/api/dumate/app/token/get')
  assert.equal(init.redirect, 'manual', 'a 302 to the login page IS the expired verdict; never follow it')
  assert.equal(init.headers.Cookie, 'bce-sessionid=abc123; BDUSS=xyz')
  assert.ok(String(init.headers['User-Agent']).includes('DuMate'))
  assert.equal(init.headers.Referer, 'https://console.bce.baidu.com/')

  // A second token() within the margin spends nothing.
  assert.equal(await cloud.token(), 'gw-token-1')
  assert.equal(calls.length, 1)
  assert.equal(cloud.peek().expiresAt > Date.now(), true)

  // invalidate() forces the next call to re-exchange.
  cloud.invalidate()
  assert.equal(cloud.peek(), null)
}

{
  // A 302 to the login page: expired, not a token error.
  const cloud = createCloudToken({
    fetchImpl: async () => fakeResponse({ status: 302, headers: new Headers({ location: 'https://login.bce.baidu.com/' }) }),
  })
  await assert.rejects(() => cloud.token(), error => error instanceof CloudError && error.code === 'login-expired')
}

{
  // HTTP 200 with an HTML login page (some gateways answer soft).
  const cloud = createCloudToken({
    fetchImpl: async () => fakeResponse({ status: 200, body: '<!DOCTYPE html><html><head><title>登录</title>' }),
  })
  await assert.rejects(() => cloud.token(), error => error instanceof CloudError && error.code === 'login-expired')
}

{
  // code !== 0 with a re-login message: expired.
  const cloud = createCloudToken({
    fetchImpl: async () => fakeResponse({ status: 200, body: JSON.stringify({ code: 401, message: '请重新登录' }) }),
  })
  await assert.rejects(() => cloud.token(), error => error instanceof CloudError && error.code === 'login-expired')
}

{
  // code !== 0 otherwise: a plain token failure (retryable upstream trouble).
  const cloud = createCloudToken({
    fetchImpl: async () => fakeResponse({ status: 200, body: JSON.stringify({ code: 500, message: 'backend busy' }) }),
  })
  await assert.rejects(() => cloud.token(), error => error instanceof CloudError && error.code === 'token'
    && error.message.includes('code=500'))
}

{
  // code 0 but an empty token: still a token failure, never a silent ''.
  const cloud = createCloudToken({
    fetchImpl: async () => fakeResponse({ status: 200, body: JSON.stringify({ code: 0, result: { token: '' } }) }),
  })
  await assert.rejects(() => cloud.token(), error => error instanceof CloudError && error.code === 'token')
}

{
  // Network down: 'network', with the cause message inside.
  const cloud = createCloudToken({
    fetchImpl: async () => { throw new Error('fetch failed: ENOTFOUND console.bce.baidu.com') },
  })
  await assert.rejects(() => cloud.token(), error => error instanceof CloudError && error.code === 'network'
    && error.message.includes('ENOTFOUND'))
}

{
  // Abort/timeout classification.
  const timeoutError = new Error('timed out')
  timeoutError.name = 'TimeoutError'
  const cloud = createCloudToken({ fetchImpl: async () => { throw timeoutError } })
  await assert.rejects(() => cloud.token(), error => error instanceof CloudError && error.code === 'timeout')
}

{
  // expired_at in the past falls back to the TTL window instead of caching a
  // dead token forever.
  const cloud = createCloudToken({
    fetchImpl: async () => fakeResponse({
      status: 200,
      body: JSON.stringify({ code: 0, result: { token: 'gw-2', expired_at: new Date(Date.now() - 1000).toISOString() } }),
    }),
  })
  assert.equal(await cloud.token(), 'gw-2')
  assert.ok(cloud.peek().expiresAt > Date.now(), 'a past expiry is replaced by now + TTL')
}

// ------------------------------------------------------------- cloud route
{
  clearCookie()
  const { createCloudHandler, CLOUD_PATH } = await import('../src/host/cloud-route.js')
  assert.equal(CLOUD_PATH, '/api/dumate-gateway/cloud')

  let invalidations = 0
  const cloudStub = {
    token: async () => 'stub',
    invalidate: () => { invalidations++ },
    peek: () => ({ expiresAt: Date.now() + 60000 }),
  }
  const handler = createCloudHandler({
    cloud: cloudStub,
    loadCookie,
    saveCookie,
    clearCookie,
    fingerprint: cookieFingerprint,
    storedNames: storedCookieNames,
  })

  // GET with nothing stored: cookie null, and the token peek still answers.
  let res = await handler(new Request('http://localhost' + CLOUD_PATH, { method: 'GET' }))
  assert.equal(res.status, 200)
  let payload = await res.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.cookie, null)
  assert.equal(payload.token.expiresAt > Date.now(), true)

  // POST a bad paste: 400 with the CloudError code, nothing stored.
  res = await handler(new Request('http://localhost' + CLOUD_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cookie: 'BDUSS=only' }),
  }))
  assert.equal(res.status, 400)
  payload = await res.json()
  assert.equal(payload.ok, false)
  assert.equal(payload.error, 'bad-cookie')
  assert.equal(loadCookie(), null)

  // POST a good paste: 200, fingerprint only, and the old token cache dies.
  res = await handler(new Request('http://localhost' + CLOUD_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cookie: 'bce-sessionid=s2; BDUSS=b2; STOKEN=k2' }),
  }))
  assert.equal(res.status, 200)
  payload = await res.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.cookie.names, 3)
  assert.equal(typeof payload.cookie.fingerprint, 'string')
  assert.equal('cookie' in payload === false || typeof payload.cookie === 'object', true)
  assert.equal(invalidations, 1)

  // GET now shows the fingerprint and the count -- never a value.
  res = await handler(new Request('http://localhost' + CLOUD_PATH, { method: 'GET' }))
  payload = await res.json()
  assert.equal(payload.cookie.names, 3)
  assert.ok(!JSON.stringify(payload).includes('s2'), 'the raw cookie never travels back')

  // DELETE forgets it and invalidates again.
  res = await handler(new Request('http://localhost' + CLOUD_PATH, { method: 'DELETE' }))
  assert.equal(res.status, 200)
  payload = await res.json()
  assert.equal(payload.cookie, null)
  assert.equal(loadCookie(), null)
  assert.equal(invalidations, 2)

  // Anything else is a 405.
  res = await handler(new Request('http://localhost' + CLOUD_PATH, { method: 'PUT' }))
  assert.equal(res.status, 405)
}

// ---------------------------------------------- discovery in cloud mode
{
  const { setCloudMode, readCatalog, invalidateCatalog } = await import('../src/upstream/discovery.js')
  const tokenThunk = async () => 'gw-token'
  tokenThunk.invalidate = () => {}
  setCloudMode({ token: tokenThunk })
  invalidateCatalog()

  const catalog = readCatalog({ mode: 'curated' })
  assert.ok(catalog !== null, 'the cloud catalog does not depend on a desktop state file')
  assert.equal(catalog.cloud, true)
  assert.equal(catalog.baseURL, CLOUD_GATEWAY_BASE)
  assert.equal(catalog.apiKey, tokenThunk, 'callers get the thunk; openai-client awaits it per request')
  assert.ok(catalog.models.length > 10, 'the snapshot feeds the picker')
  assert.ok(catalog.models.some(model => model.id === 'model-text'), 'the smart-routing alias survives curation')

  // Cloud mode off: the catalog goes back to whatever the desktop state says
  // (null on this box, or the live file when it exists -- either way, not cloud).
  setCloudMode(null)
  invalidateCatalog()
  const after = readCatalog({ mode: 'curated' })
  assert.ok(after === null || after.cloud !== true)
}

console.log('cloud: all assertions passed')
