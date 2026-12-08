// DuMate points: the daily check-in and the balance it lands in.
//
// The desktop app keeps the account session in Chromium's cookie store and
// exposes it to its own JS through two files:
//
//   %APPDATA%\qianfan-desktop-app\.cookie-key  32 raw bytes, the AES-256-GCM key
//   %APPDATA%\qianfan-desktop-app\auth.json    `cookies`: base64(iv|tag|ciphertext)
//
// Calling the console with that cookie is what the app's own "Daily check-in"
// button does (`POST /api/dumate/points/loginBonus`), so this module does the
// same thing without the Electron window. It does not need the headless backend
// either: the check-in is an HTTPS call to console.bce.baidu.com, not to the
// two local binaries. Cookies expire on their own schedule; a stale session
// reports a clear error instead of pretending the day was claimed, and the
// check-in can renew it headlessly through `refreshSession` (see
// session-refresh.js) — no desktop app required.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import crypto from 'node:crypto'
import https from 'node:https'

/** Console base URL the desktop app talks to. */
export const CONSOLE_ORIGIN = 'https://console.bce.baidu.com'

/**
 * Host the stored cookies are filtered for. The app sends only the jar entries
 * whose domain matches the target URL (app.asar `buildCookieHeader`), and the
 * console refuses the whole call when a foreign-domain cookie of the same name
 * rides along — a real account here keeps `BDUSS` for `.baidu.com` and for
 * another domain at once, and sending both makes the claim answer
 * `登录凭证已过期，请重新登录` even though every read still works.
 */
export const CONSOLE_HOST = new URL(CONSOLE_ORIGIN).hostname

/** Paths the desktop bundle uses (see app.asar: claimLoginBonus / getInfo). */
export const PATHS = {
  loginBonus: '/api/dumate/points/loginBonus',
  loginBonusInfo: '/api/dumate/points/loginBonusInfo',
  quota: '/api/dumate/points/quota_overview',
  // Per-request spend ledger; the range total comes back in `consumedPoints`
  // even with `limit=1`, so "today" costs one call and no paging.
  usageRecords: '/api/dumate/points/records/usage',
}

/** Raised for anything the panel should show as a sentence, not a stack. */
export class PointsError extends Error {
  /**
   * @param {string} code - stable machine code, e.g. 'not-signed-in'.
   * @param {string} message - sentence for the panel.
   * @param {unknown} [cause]
   */
  constructor(code, message, cause) {
    super(message)
    this.name = 'PointsError'
    this.code = code
    this.cause = cause
  }
}

/**
 * Where the desktop app keeps its session.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function defaultAppDataDir(env = process.env) {
  const base = env.APPDATA
  return typeof base === 'string' && base !== '' ? join(base, 'qianfan-desktop-app') : null
}

/**
 * Read and decrypt the cookie list the desktop app stores.
 *
 * @param {string} appDataDir
 * @returns {any[]} the cookie records, exactly as the app wrote them
 */
export function readCookieList(appDataDir) {
  const keyPath = join(appDataDir, '.cookie-key')
  const authPath = join(appDataDir, 'auth.json')

  let key
  try {
    key = readFileSync(keyPath)
  } catch (error) {
    throw new PointsError('no-cookie-key',
      'DuMate has not stored a session key yet. Open the DuMate app once and sign in.', error)
  }
  if (key.length !== 32) {
    throw new PointsError('bad-cookie-key',
      `The DuMate cookie key is ${key.length} bytes, not 32. Open the app once so it rewrites the file.`)
  }

  let auth
  try {
    auth = JSON.parse(readFileSync(authPath, 'utf8'))
  } catch (error) {
    throw new PointsError('not-signed-in',
      'DuMate is not signed in: auth.json is missing or unreadable.', error)
  }

  const encoded = auth?.cookies
  if (typeof encoded !== 'string' || encoded === '') {
    throw new PointsError('not-signed-in', 'DuMate is not signed in: auth.json carries no cookies.')
  }

  let cookies
  try {
    const buffer = Buffer.from(encoded, 'base64')
    const iv = buffer.subarray(0, 12)
    const tag = buffer.subarray(12, 28)
    const ciphertext = buffer.subarray(28)
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAuthTag(tag)
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
    cookies = JSON.parse(plain)
  } catch (error) {
    throw new PointsError('cookies-unreadable',
      'The stored DuMate cookies could not be decrypted. Open the app once so it refreshes them.', error)
  }

  if (!Array.isArray(cookies)) {
    throw new PointsError('cookies-unreadable', 'The stored DuMate cookies are not a list.')
  }
  return cookies
}

/**
 * Does this stored cookie apply to `hostname`? Mirrors app.asar
 * `buildCookieHeader`/`extractCsrfToken`: a leading dot is stripped and the
 * domain must be equal to the host or a suffix of it. A record without a
 * domain applies everywhere.
 *
 * @param {any} cookie
 * @param {string} hostname
 */
export function cookieAppliesToHost(cookie, hostname) {
  const domain = typeof cookie?.domain === 'string' ? cookie.domain : ''
  if (domain === '') return true
  const bare = domain.startsWith('.') ? domain.slice(1) : domain
  if (bare === '') return true
  return hostname === bare || hostname.endsWith(`.${bare}`)
}

/**
 * Drop records whose `expirationDate` has passed, as app.asar
 * `filterExpiredCookies` does. A session cookie carries no expiry and stays.
 *
 * @param {any[]} cookies
 * @param {number} [nowSeconds]
 */
export function dropExpiredCookies(cookies, nowSeconds = Date.now() / 1000) {
  return cookies.filter(cookie =>
    typeof cookie?.expirationDate !== 'number' || cookie.expirationDate > nowSeconds)
}

/**
 * Rebuild the credentials the app sends to the console: the Cookie header and
 * the `csrftoken` header, which the app derives from its `bce-user-info` cookie
 * (see app.asar `extractCsrfToken` — the value without its quotes).
 *
 * The selection and the serialization follow app.asar `buildCookieHeader`
 * exactly, because the console validates the claim against the header the app
 * itself would send:
 *   - only cookies that apply to `hostname` and have not expired;
 *   - quotes around the value stripped, then re-added when the value holds one
 *     of `: | ; =` or whitespace;
 *   - no skipping of empty values. A live jar holds
 *     `__bce-console-referrer__=` with nothing after the `=`, and dropping that
 *     one pair makes the claim answer `登录凭证已过期，请重新登录` while every
 *     read still succeeds — the only difference between a working and a failing
 *     request.
 *
 * @param {any[]} cookies
 * @param {string} [hostname]
 * @returns {{cookie: string, csrftoken: string}}
 */
export function credentialsFromCookies(cookies, hostname = CONSOLE_HOST) {
  const parts = []
  let csrftoken = ''
  for (const cookie of dropExpiredCookies(cookies)) {
    if (!cookieAppliesToHost(cookie, hostname)) continue
    const name = typeof cookie?.name === 'string' ? cookie.name : ''
    if (name === '') continue
    const bare = String(cookie?.value ?? '').replace(/^["']+|["']+$/g, '')
    if (name === 'bce-user-info') csrftoken = bare
    parts.push(`${name}=${/[:|;=\s]/.test(bare) ? `"${bare}"` : bare}`)
  }

  return { cookie: parts.join('; '), csrftoken }
}

/**
 * Read, decrypt and rebuild the credentials in one step.
 *
 * @param {string} appDataDir
 * @param {string} [hostname]
 * @returns {{cookie: string, csrftoken: string}}
 */
export function readCredentials(appDataDir, hostname = CONSOLE_HOST) {
  return credentialsFromCookies(readCookieList(appDataDir), hostname)
}

/**
 * Rebuild the Cookie header the app sends to the console.
 *
 * @param {string} appDataDir
 * @param {string} [hostname]
 * @returns {string}
 */
export function readCookieHeader(appDataDir, hostname = CONSOLE_HOST) {
  return readCredentials(appDataDir, hostname).cookie
}

/**
 * @typedef {{status: number, json: any, text: string}} ConsoleReply
 */

/**
 * One HTTPS request to the console. Environment proxies are deliberately not
 * used: the desktop app talks to the console directly, and the machine's proxy
 * settings are for the model traffic, not this.
 *
 * @param {string} origin
 * @param {string} path
 * @param {{method?: string, body?: unknown, cookie: string, csrftoken?: string, deviceId?: string, timeout?: number}} options
 * @returns {Promise<ConsoleReply>}
 */
export function consoleRequest(origin, path, options) {
  const { method = 'GET', body = null, cookie, csrftoken = '', deviceId = '', timeout = 20000 } = options
  return new Promise((resolve, reject) => {
    const url = new URL(origin + path)
    const payload = body === null ? null : Buffer.from(JSON.stringify(body))
    /** @type {Record<string, string>} */
    const headers = {
      Cookie: cookie,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      Origin: origin,
      Referer: origin + '/',
      'X-Dumate-Client-Type': 'desktop',
      'dumate-version': '1.0.93',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 DuMate/1.0.93 Chrome/150.0.0.0 Electron/43.1.1 Safari/537.36',
    }
    if (csrftoken !== '') headers.csrftoken = csrftoken
    if (deviceId !== '') headers['X-Dumate-Device-Id'] = deviceId
    if (payload !== null) headers['Content-Length'] = String(payload.length)

    const request = https.request({
      hostname: url.hostname,
      port: url.port === '' ? 443 : Number(url.port),
      path: url.pathname + url.search,
      method,
      headers,
      timeout,
    }, response => {
      /** @type {Buffer[]} */
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try {
          json = JSON.parse(text)
        } catch {
          // A login redirect comes back as HTML; the caller reports that.
        }
        resolve({ status: response.statusCode ?? 0, json, text })
      })
    })
    request.on('timeout', () => request.destroy(new PointsError('timeout', 'The DuMate console did not answer in time.')))
    request.on('error', error => reject(error instanceof PointsError
      ? error
      : new PointsError('network', `Could not reach the DuMate console: ${error instanceof Error ? error.message : String(error)}`, error)))
    if (payload !== null) request.write(payload)
    request.end()
  })
}

/**
 * The check-in and balance front end.
 *
 * @param {object} [options]
 * @param {string | null} [options.appDataDir]
 * @param {string} [options.origin]
 * @param {(origin: string, path: string, options: {method?: string, body?: unknown, cookie: string}) => Promise<ConsoleReply>} [options.request]
 * @param {() => Promise<{cookie: string, csrftoken: string}> | null} [options.refreshSession]
 *   Renews the stale console session headlessly; when present, a `login-expired`
 *   claim renews once and retries instead of asking for the desktop app.
 * @param {{info?: Function, warn?: Function} | null} [options.logger]
 */
export function createPoints(options = {}) {
  const {
    appDataDir = defaultAppDataDir(),
    origin = CONSOLE_ORIGIN,
    request = consoleRequest,
    refreshSession = null,
    logger = null,
  } = options

  let cookieCache = null
  let lastError = null
  let lastReadAt = null

  function credentials() {
    if (appDataDir === null || appDataDir === undefined) {
      throw new PointsError('no-appdata', 'This machine does not expose %APPDATA%, so DuMate cookies cannot be found.')
    }
    if (cookieCache !== null) return cookieCache
    cookieCache = readCredentials(appDataDir)
    return cookieCache
  }

  /** Drop the cached cookie so the next call re-reads the files. */
  function invalidate() {
    cookieCache = null
  }

  /**
   * One console call that turns a transport or API failure into PointsError.
   *
   * @param {string} path
   * @param {{method?: string, body?: unknown}} [init]
   */
  async function call(path, init = {}) {
    const stored = credentials()
    let reply
    try {
      reply = await request(origin, path, {
        method: init.method ?? 'GET',
        body: init.body ?? null,
        cookie: stored.cookie,
        csrftoken: stored.csrftoken,
        deviceId: readDeviceId(appDataDir) ?? '',
      })
    } catch (error) {
      if (error instanceof PointsError) {
        if (error.code === 'cookies-unreadable' || error.code === 'not-signed-in' || error.code === 'no-cookie-key') {
          // The files may have been refreshed by the app since we read them.
          invalidate()
        }
        throw error
      }
      throw new PointsError('network', error instanceof Error ? error.message : String(error), error)
    }

    if (reply.status !== 200) {
      if (reply.status === 401 || reply.status === 403) {
        invalidate()
        throw new PointsError('session-expired',
          'The DuMate session expired. Open the DuMate app once, then try again.')
      }
      throw new PointsError(`http-${reply.status}`,
        `The DuMate console answered HTTP ${reply.status}.`)
    }

    const json = reply.json
    if (json === null || typeof json !== 'object') {
      invalidate()
      throw new PointsError('session-expired',
        'The DuMate console returned a page instead of JSON — the session has probably expired.')
    }

    // The claim answers `{success: false, message: {global: '登录凭证已过期…'}}`
    // when the console session is stale: reads still work, writes do not.
    if (json.success === false) {
      const message = globalMessage(json.message) ?? 'The DuMate console refused the call.'
      if (/登录|凭证|过期|expired|sign ?in/i.test(message)) {
        invalidate()
        throw new PointsError('login-expired',
          `The DuMate console session expired (${message}). Open the DuMate app, sign in once (or press check-in there), then try again.`)
      }
      throw new PointsError('api', message)
    }

    if (json.code !== 0) {
      throw new PointsError('api',
        typeof json.message === 'string' && json.message !== ''
          ? json.message
          : `The DuMate console rejected the call (code ${String(json.code)}).`)
    }
    return json.result ?? null
  }

  /** Balance from `/points/quota_overview`. */
  async function readQuota() {
    const query = '?timezone=Asia%2FShanghai&clientType=desktop&ignoreLoginBonus=true'
    const result = await call(PATHS.quota + query)
    const total = numberOr(result?.totalPoints)
    const used = numberOr(result?.usedPoints)
    return {
      total,
      used,
      available: Math.round((total - used) * 100) / 100,
      isSubscribed: result?.isSubscribed === true,
      subscriptionCount: Array.isArray(result?.subscription) ? result.subscription.length : 0,
    }
  }

  /** Today's check-in state from `/points/loginBonusInfo`. */
  async function readLogin() {
    const result = await call(PATHS.loginBonusInfo)
    return {
      hasIssued: result?.hasIssued === true,
      totalTimes: numberOr(result?.totalTimes),
      totalPoints: numberOr(result?.totalPoints),
      signInDays: Array.isArray(result?.signInDays) ? result.signInDays.filter(day => typeof day === 'string') : [],
    }
  }

  /**
   * Points spent since local midnight, from the per-request usage ledger.
   * `limit=1` is enough: the endpoint returns the range's `consumedPoints`
   * regardless of how many rows are listed, and the row count would otherwise
   * force paging. `requests` is the number of billed calls today.
   */
  async function readTodayUsed(nowMs = Date.now()) {
    const start = startOfLocalDay(nowMs)
    const end = Math.floor(nowMs / 1000)
    const query = `${PATHS.usageRecords}?startAt=${start}&endAt=${end}&page=1&limit=1`
    const result = await call(query)
    return {
      used: Math.round(numberOr(result?.consumedPoints) * 100) / 100,
      requests: numberOr(result?.totalCount),
      since: start * 1000,
      readAt: nowMs,
    }
  }

  /** Unix seconds at local midnight for `nowMs`. */
  function startOfLocalDay(nowMs) {
    const date = new Date(nowMs)
    return Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 1000)
  }

  /**
   * Balance + check-in state + today's spend in one payload for the panel.
   * Never throws: a failure becomes `{ok:false, error, message}`. The "today"
   * read is best-effort — a failure there still returns balance and login.
   */
  async function status() {
    try {
      const [quota, login] = await Promise.all([readQuota(), readLogin()])
      const today = await readTodayUsed().catch(error => {
        const points = asPointsError(error)
        logger?.warn?.(`[dumate-gateway] today's points unreadable: ${points.message}`)
        return null
      })
      lastError = null
      lastReadAt = Date.now()
      return { ok: true, quota, login, today, checkedAt: lastReadAt, error: null, message: null }
    } catch (error) {
      const points = asPointsError(error)
      lastError = points
      return { ok: false, quota: null, login: null, today: null, checkedAt: Date.now(), error: points.code, message: points.message }
    }
  }

  /**
   * One claim attempt. Throws PointsError on a refused/expired session so the
   * caller can decide whether to renew; resolves with the panel payload on
   * success. `already: true` when the console says the day was already claimed,
   * so a second call is harmless.
   */
  async function claimOnce() {
    const result = await call(PATHS.loginBonus, { method: 'POST', body: {} })
    const granted = describeGrant(result)
    lastError = null

    let after = null
    try {
      after = await readQuota()
    } catch {
      // The claim is the point of the call; a failed re-read must not hide it.
    }

    return {
      ok: true,
      already: granted.already,
      granted: granted.points,
      raw: granted.raw,
      quota: after,
      checkedAt: Date.now(),
      error: null,
      message: granted.message,
    }
  }

  function failure(points) {
    lastError = points
    return { ok: false, already: false, granted: null, quota: null, checkedAt: Date.now(), error: points.code, message: points.message }
  }

  /**
   * Claim today's login bonus. A stale console session is renewed headlessly
   * once (when `refreshSession` is wired) and the claim retried; without it, or
   * if the renewal fails, the original login-expired sentence is returned.
   */
  async function checkIn() {
    try {
      return await claimOnce()
    } catch (error) {
      const points = asPointsError(error)
      if (points.code === 'login-expired' && refreshSession !== null) {
        try {
          const renewed = await refreshSession()
          // Adopt the browser's live jar for the retry; it is newer than disk.
          cookieCache = { cookie: renewed.cookie, csrftoken: renewed.csrftoken }
          logger?.info?.('[dumate-gateway] renewed the console session headlessly; retrying the check-in')
          return await claimOnce()
        } catch (refreshError) {
          const refresh = asPointsError(refreshError)
          logger?.warn?.(`[dumate-gateway] session refresh failed: ${refresh.message}`)
          // Keep the original, more actionable sentence; the panel already says
          // the session expired.
          return failure(points)
        }
      }
      return failure(points)
    }
  }

  /**
   * Check in only when today is not claimed yet. Used when headless starts;
   * failures are logged and swallowed so a points problem never blocks chat.
   */
  async function ensureCheckedIn() {
    const login = await readLogin().catch(error => {
      const points = asPointsError(error)
      logger?.warn?.(`[dumate-gateway] check-in skipped: ${points.message}`)
      return null
    })
    if (login === null) return { ok: false, skipped: true, reason: 'state-unreadable' }
    if (login.hasIssued === true) {
      logger?.info?.('[dumate-gateway] today is already checked in')
      return { ok: true, skipped: true, reason: 'already-claimed', granted: null }
    }
    const claimed = await checkIn()
    if (claimed.ok === true) {
      logger?.info?.(claimed.already === true
        ? '[dumate-gateway] today was already checked in'
        : `[dumate-gateway] checked in; ${claimed.message}`)
    } else {
      logger?.warn?.(`[dumate-gateway] check-in failed: ${claimed.message}`)
    }
    return claimed
  }

  return {
    readCookies: credentials,
    invalidate,
    status,
    checkIn,
    ensureCheckedIn,
    get lastError() {
      return lastError
    },
    get lastReadAt() {
      return lastReadAt
    },
  }
}

/**
 * The console answers the claim with a boolean, or with an object that carries
 * the grant. Both shapes are treated as "success"; only an explicit `false`
 * means the day was already claimed.
 *
 * @param {unknown} result
 * @returns {{already: boolean, points: number | null, message: string, raw: unknown}}
 */
export function describeGrant(result) {
  if (result === false) {
    return { already: true, points: null, message: 'Today is already checked in.', raw: result }
  }
  if (typeof result === 'number') {
    return { already: false, points: result, message: `Checked in: +${result} points.`, raw: result }
  }
  if (result !== null && typeof result === 'object') {
    const record = /** @type {Record<string, unknown>} */ (result)
    const points = firstNumber([record.points, record.grantedPoints, record.point, record.amount, record.bonusPoints])
    const already = record.hasIssued === false ? false : record.already === true || record.issued === false
    return {
      already,
      points,
      message: points === null
        ? (already ? 'Today is already checked in.' : 'Checked in.')
        : (already ? 'Today is already checked in.' : `Checked in: +${points} points.`),
      raw: result,
    }
  }
  return { already: false, points: null, message: 'Checked in.', raw: result }
}

/**
 * @param {unknown[]} values
 * @returns {number | null}
 */
function firstNumber(values) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return null
}

/**
 * @param {unknown} value
 * @returns {number}
 */
function numberOr(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

/**
 * The device id the app sends as `X-Dumate-Device-Id`. Optional: an older
 * app may not have written it, and the console tolerates its absence.
 *
 * @param {string} appDataDir
 * @returns {string | null}
 */
export function readDeviceId(appDataDir) {
  try {
    const parsed = JSON.parse(readFileSync(join(appDataDir, 'qianfan_desk_xdg', 'data', 'sts', 'device_id.json'), 'utf8'))
    return typeof parsed?.device_id === 'string' && parsed.device_id !== '' ? parsed.device_id : null
  } catch {
    return null
  }
}

/**
 * The console sometimes nests its message as `{global: '…'}`.
 *
 * @param {unknown} message
 * @returns {string | null}
 */
function globalMessage(message) {
  if (typeof message === 'string' && message !== '') return message
  if (message !== null && typeof message === 'object') {
    const global = /** @type {Record<string, unknown>} */ (message).global
    if (typeof global === 'string' && global !== '') return global
  }
  return null
}

/**
 * @param {unknown} error
 * @returns {PointsError}
 */
function asPointsError(error) {
  if (error instanceof PointsError) return error
  return new PointsError('unknown', error instanceof Error ? error.message : String(error), error)
}
