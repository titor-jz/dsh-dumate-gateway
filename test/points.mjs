// Points: cookie decryption, the check-in call shapes and the panel route.
//
// Nothing here touches the network. The console client takes an injected
// `request`, so every reply — including the odd ones — is a fixture.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createPoints, describeGrant, readCookieHeader, PointsError } from '../src/upstream/points.js'
import { createPointsHandler, POINTS_PATH } from '../src/host/points-route.js'

// --------------------------------------------------------------- fixture files
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dumate-points-'))
const key = crypto.randomBytes(32)
fs.writeFileSync(path.join(dir, '.cookie-key'), key)

const cookieList = [
  { name: 'BDUSS', value: 'abc123' },
  { name: 'STOKEN', value: 'has space' },
  { name: 'EMPTY', value: '' },
  { name: 'UNDEF', value: 'undefined' },
]
const iv = crypto.randomBytes(12)
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(cookieList), 'utf8')), cipher.final()])
const tag = cipher.getAuthTag()
fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({
  cookies: Buffer.concat([iv, tag, ciphertext]).toString('base64'),
}))

const header = readCookieHeader(dir)
assert.match(header, /^BDUSS=abc123; STOKEN="has space"$/, 'cookies join with ;, empty values drop, spaces get quoted')

// A missing key file is a sentence, not a stack trace.
const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dumate-points-empty-'))
assert.throws(() => readCookieHeader(emptyDir), error => {
  assert.ok(error instanceof PointsError)
  assert.equal(error.code, 'no-cookie-key')
  assert.match(error.message, /Open the DuMate app once/)
  return true
})

// ------------------------------------------------------------- described grant
assert.deepEqual(
  (() => { const g = describeGrant(true); return [g.already, g.points] })(),
  [false, null],
  'a bare true means claimed, with no number to show',
)
assert.deepEqual((() => { const g = describeGrant(false); return [g.already, g.message] })(),
  [true, 'Today is already checked in.'])
assert.equal(describeGrant(500).points, 500)
assert.equal(describeGrant({ points: '500' }).points, 500)
assert.equal(describeGrant({ grantedPoints: 500 }).points, 500)
assert.match(describeGrant({ points: 500 }).message, /\+500 points/)

// ---------------------------------------------------------------- fake console
/** @type {{calls: {path: string, method: string}[], handler: (path: string, init: any) => any}} */
const console_ = { calls: [], handler: () => ({ status: 200, json: { code: 0, return_value: null, result: null }, text: '' }) }
const request = async (origin, p, init) => {
  console_.calls.push({ path: p, method: init.method })
  return console_.handler(p, init)
}
const points = createPoints({ appDataDir: dir, request })

console_.handler = p => p.startsWith('/api/dumate/points/quota_overview')
  ? { status: 200, json: { code: 0, result: { totalPoints: '32920.00', usedPoints: '497.22', isSubscribed: true } } }
  : p.startsWith('/api/dumate/points/records/usage')
    ? { status: 200, json: { code: 0, result: { totalCount: 149, consumedPoints: '1792.95', list: [] } } }
    : { status: 200, json: { code: 0, result: { totalTimes: 3, totalPoints: 1500, hasIssued: false, signInDays: ['2026-12-01', '2026-12-02'] } } }

const status = await points.status()
assert.equal(status.ok, true)
assert.deepEqual(status.quota, { total: 32920, used: 497.22, available: 32422.78, isSubscribed: true, subscriptionCount: 0 })
assert.equal(status.login.hasIssued, false)
assert.equal(status.login.signInDays.length, 2)
assert.equal(status.login.totalTimes, 3)
// Today's spend: one range query, limit=1 — the total comes back regardless.
assert.equal(status.today.used, 1792.95)
assert.equal(status.today.requests, 149)
assert.equal(status.today.since % 1000, 0)
const usageCall = console_.calls.find(call => call.path.startsWith('/api/dumate/points/records/usage'))
assert.match(usageCall.path, /limit=1$/, 'the range total needs no rows, so no paging')
const startAt = Number(new URL('https://x' + usageCall.path).searchParams.get('startAt'))
assert.ok(Math.abs(startAt * 1000 - status.today.since) < 1000, 'the query starts at local midnight')

// The ledger failing must not take the balance down with it.
console_.handler = p => p.startsWith('/api/dumate/points/records/usage')
  ? { status: 500, json: null, text: 'boom' }
  : p.startsWith('/api/dumate/points/quota_overview')
    ? { status: 200, json: { code: 0, result: { totalPoints: '32920.00', usedPoints: '497.22', isSubscribed: true } } }
    : { status: 200, json: { code: 0, result: { totalTimes: 3, totalPoints: 1500, hasIssued: true, signInDays: [] } } }
const partial = await points.status()
assert.equal(partial.ok, true)
assert.equal(partial.today, null)
assert.equal(partial.quota.available, 32422.78, 'balance still shows when today is unreadable')

// A claim with a numeric result: one POST, then the balance is re-read.
console_.calls = []
console_.handler = p => p.startsWith('/api/dumate/points/quota_overview')
  ? { status: 200, json: { code: 0, result: { totalPoints: 33420, usedPoints: 497.22 } } }
  : { status: 200, json: { code: 0, result: 500 } }
const claim = await points.checkIn()
assert.equal(claim.ok, true)
assert.equal(claim.already, false)
assert.equal(claim.granted, 500)
assert.equal(claim.quota.available, 32922.78)
assert.deepEqual(console_.calls.map(call => call.method), ['POST', 'GET'], 'claim posts once, then reads the balance')

// The console says the day was already claimed: reported, not thrown.
console_.handler = p => p.startsWith('/api/dumate/points/quota_overview')
  ? { status: 200, json: { code: 0, result: { totalPoints: 33420, usedPoints: 497.22 } } }
  : { status: 200, json: { code: 0, result: false } }
const again = await points.checkIn()
assert.equal(again.ok, true)
assert.equal(again.already, true)
assert.match(again.message, /already checked in/i)

// Expired session: the panel needs one sentence, and the cookie cache must drop.
console_.handler = () => ({ status: 401, json: null, text: 'login' })
const expired = await points.status()
assert.equal(expired.ok, false)
assert.equal(expired.error, 'session-expired')
assert.match(expired.message, /Open the DuMate app once/)

// An API-level rejection keeps the console's own message.
console_.handler = () => ({ status: 200, json: { code: 403100, message: 'quota not enabled' }, text: '' })
const rejected = await points.status()
assert.equal(rejected.ok, false)
assert.equal(rejected.error, 'api')
assert.equal(rejected.message, 'quota not enabled')

// ensureCheckedIn: no POST when the day is already claimed…
console_.calls = []
console_.handler = () => ({ status: 200, json: { code: 0, result: { hasIssued: true, totalTimes: 9, signInDays: [] } } })
const skipped = await points.ensureCheckedIn()
assert.equal(skipped.skipped, true)
assert.equal(skipped.reason, 'already-claimed')
assert.equal(console_.calls.length, 1, 'state read only, nothing claimed')

// …and exactly one POST when it is not.
console_.calls = []
console_.handler = p => p.startsWith('/api/dumate/points/quota_overview')
  ? { status: 200, json: { code: 0, result: { totalPoints: 33420, usedPoints: 497.22 } } }
  : (p.endsWith('/loginBonusInfo')
    ? { status: 200, json: { code: 0, result: { hasIssued: false, totalTimes: 3, signInDays: [] } } }
    : { status: 200, json: { code: 0, result: 500 } })
const auto = await points.ensureCheckedIn()
assert.equal(auto.ok, true)
assert.deepEqual(console_.calls.map(call => call.method), ['GET', 'POST', 'GET'], 'one state read, one claim, one balance read')

// The real console shape for a stale session: HTTP 200, success:false, and the
// reason nested under message.global. Reads still work then, writes do not.
console_.handler = () => ({ status: 200, json: { success: false, message: { global: '登录凭证已过期，请重新登录' } }, text: '' })
const stale = await points.checkIn()
assert.equal(stale.ok, false)
assert.equal(stale.error, 'login-expired')
assert.match(stale.message, /Open the DuMate app/)

// ------------------------------------------------------------ the panel route
console_.handler = p => p.startsWith('/api/dumate/points/quota_overview')
  ? { status: 200, json: { code: 0, result: { totalPoints: 33420, usedPoints: 497.22 } } }
  : { status: 200, json: { code: 0, result: 500 } }
const route = createPointsHandler({ points })
const getResponse = await route(new Request('http://x' + POINTS_PATH, { method: 'GET' }))
assert.equal(getResponse.status, 200)
const getBody = await getResponse.json()
assert.equal(typeof getBody.ok, 'boolean')

const disabled = createPointsHandler({ points: null })
const disabledResponse = await disabled(new Request('http://x' + POINTS_PATH, { method: 'POST', body: '{}' }))
assert.equal(disabledResponse.status, 503)
assert.equal((await disabledResponse.json()).error, 'points_disabled')

const postResponse = await route(new Request('http://x' + POINTS_PATH, {
  method: 'POST',
  body: JSON.stringify({ action: 'checkin' }),
}))
assert.equal(postResponse.status, 200)
assert.equal((await postResponse.json()).ok, true)

// An unknown action is refused instead of silently claiming.
const badAction = await route(new Request('http://x' + POINTS_PATH, {
  method: 'POST',
  body: JSON.stringify({ action: 'reset' }),
}))
assert.equal(badAction.status, 400)

fs.rmSync(dir, { recursive: true, force: true })
fs.rmSync(emptyDir, { recursive: true, force: true })

console.log('points: ok (cookie decryption, grant shapes, error mapping, auto check-in, panel route)')
