// Session refresh: the check-in renews a stale console session headlessly.
//
// No real browser here — `refreshSession` is injected into createPoints, so the
// tests pin the wiring: when it runs, what the retry uses, and what the panel
// sees when it fails. The live Chrome pass is covered by the probe that proved
// the mechanism (headless SSO refresh mints fresh console-session cookies).
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createPoints, PointsError } from '../src/upstream/points.js'
import { credentialsFromJar, resolveChromePath } from '../src/upstream/session-refresh.js'

// --------------------------------------------------------------- fixture files
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dumate-refresh-'))
const key = crypto.randomBytes(32)
fs.writeFileSync(path.join(dir, '.cookie-key'), key)
const cookieList = [
  { name: 'BDUSS', value: 'abc123' },
  { name: 'bce-user-info', value: '"uid"' },
]
const iv = crypto.randomBytes(12)
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(cookieList), 'utf8')), cipher.final()])
fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({
  cookies: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64'),
}))

// --------------------------------------------------------- credentialsFromJar
const jar = credentialsFromJar([
  { name: 'bce-sessionid', value: 'sess-1' },
  { name: 'bce-user-info', value: '"uid-9"' },
  { name: 'STOKEN', value: 'has space' },
  { name: 'EMPTY', value: '' },
])
assert.equal(jar.cookie, 'bce-sessionid=sess-1; bce-user-info=uid-9; STOKEN="has space"; EMPTY=',
  'the live jar becomes the same header shape the stored cookies do: quotes are stripped before re-quoting, and an empty pair still travels')
assert.equal(jar.csrftoken, 'uid-9', 'csrftoken is bce-user-info without its quotes')

// ------------------------------------------------------------ resolveChromePath
try {
  resolveChromePath('C:/definitely/not/here.exe', { existsSync: () => false })
  assert.fail('should have thrown')
} catch (error) {
  assert.ok(error instanceof PointsError)
  assert.equal(error.code, 'no-chrome')
}
assert.equal(resolveChromePath('C:/my/chrome.exe', { existsSync: p => p === 'C:/my/chrome.exe' }), 'C:/my/chrome.exe',
  'an explicit config wins')
assert.equal(resolveChromePath(null, { existsSync: p => p.includes('Edge') }),
  String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`,
  'with no Chrome installed, Edge is the fallback')

// ---------------------------------------------------------------- fake console
const expiredReply = { status: 200, json: { success: false, message: { global: '登录凭证已过期，请重新登录' } }, text: '' }
const claimReply = { status: 200, json: { code: 0, success: true, result: 500 }, text: '' }
const quotaReply = { status: 200, json: { code: 0, result: { totalPoints: 1000, usedPoints: 0 } }, text: '' }

/** @type {{calls: {path: string, method: string, cookie: string}[], mode: string}} */
const console_ = { calls: [], mode: 'expired' }
const request = async (origin, p, init) => {
  console_.calls.push({ path: p, method: init.method, cookie: init.cookie })
  if (p.startsWith('/api/dumate/points/quota_overview')) return quotaReply
  if (p.startsWith('/api/dumate/points/loginBonus')) {
    return console_.mode === 'expired' ? expiredReply : claimReply
  }
  return { status: 200, json: { code: 0, result: { hasIssued: false, totalTimes: 1, signInDays: [] } }, text: '' }
}

// ------------------------------------------- case 1: no refreshSession wired
// (autoRefreshSession: false → index.js passes null): the stale-session
// sentence comes back unchanged and nothing else is attempted.
console_.calls = []
console_.mode = 'expired'
const plain = createPoints({ appDataDir: dir, request })
const off = await plain.checkIn()
assert.equal(off.ok, false)
assert.equal(off.error, 'login-expired')
assert.match(off.message, /Open the DuMate app/)
assert.deepEqual(console_.calls.map(call => call.method), ['POST'], 'one refused claim, no retry')

// --------------------------------------- case 2: refresh succeeds → retry wins
// The claim is refused once, the renewal hands back a live jar, and the retry
// goes out with THAT jar — not the stale stored cookie.
console_.calls = []
let refreshRuns = 0
const renewed = createPoints({
  appDataDir: dir,
  request,
  refreshSession: async () => {
    refreshRuns += 1
    console_.mode = 'ok' // the browser's SSO pass fixed the server-side session
    return { cookie: 'bce-sessionid=live-1', csrftoken: 'uid-9' }
  },
})
const won = await renewed.checkIn()
assert.equal(refreshRuns, 1, 'the renewal runs exactly once')
assert.equal(won.ok, true)
assert.equal(won.granted, 500)
const posts = console_.calls.filter(call => call.method === 'POST')
assert.equal(posts.length, 2, 'one refused claim, one retried claim')
assert.match(posts[0].cookie, /BDUSS=abc123/, 'the first attempt uses the stored cookie')
assert.equal(posts[1].cookie, 'bce-sessionid=live-1', 'the retry uses the renewed jar')

// A second check-in keeps using the adopted jar (no renewal while it works).
console_.calls = []
const again = await renewed.checkIn()
assert.equal(again.ok, true)
assert.equal(refreshRuns, 1, 'a healthy session is not renewed again')
assert.equal(console_.calls.filter(call => call.method === 'POST')[0].cookie, 'bce-sessionid=live-1')

// ----------------------------------------- case 3: refresh fails → old message
// The renewal blowing up must not replace the actionable sentence, and the
// failure must not leak a raw stack into the panel.
console_.calls = []
console_.mode = 'expired'
const warns = []
const broken = createPoints({
  appDataDir: dir,
  request,
  refreshSession: async () => { throw new Error('chrome did not come up') },
  logger: { warn: message => warns.push(String(message)) },
})
const lost = await broken.checkIn()
assert.equal(lost.ok, false)
assert.equal(lost.error, 'login-expired', 'the original code survives the failed renewal')
assert.match(lost.message, /Open the DuMate app/)
assert.equal(warns.length, 1)
assert.match(warns[0], /chrome did not come up/, 'the renewal failure is logged, not shown')
assert.deepEqual(console_.calls.map(call => call.method), ['POST'], 'no retry after a failed renewal')

// A PointsError from the renewal is logged as-is too.
const coded = createPoints({
  appDataDir: dir,
  request,
  refreshSession: async () => { throw new PointsError('no-chrome', 'No Chrome or Edge installation was found.') },
  logger: { warn: message => warns.push(String(message)) },
})
const codedResult = await coded.checkIn()
assert.equal(codedResult.error, 'login-expired')
assert.match(warns[warns.length - 1], /No Chrome or Edge/)

console.log('session-refresh: ok (jar credentials, chrome discovery, off/on/failed renewal wiring)')