// Cloud upstream: talk to DuMate's server-side gateway directly, with a pasted
// browser cookie, instead of the desktop app's local proxy.
//
// Why this exists: a phone (or any machine without the desktop app) has no
// local DuMate proxy to discover. The account itself, however, is just a Baidu
// console session, and the desktop app's own traffic shows the server-side
// shape: one GET exchanges the cookie for a short-lived gateway token, and
// chats then go to an OpenAI-compatible HTTPS endpoint with that token as the
// bearer. This module owns exactly that credential half -- cookie storage and
// the token single-flight -- so every existing caller (adapter, HTTP gateway,
// try, verify) keeps streaming through the same openai-client transport.
//
// The cookie is a full account credential (BDUSS/STOKEN/bce-sessionid). It is
// pasted by a person, stored once in $DSH_HOME/dumate-gateway/cloud.json with
// owner-only permissions, used in memory, and never logged or echoed back: the
// panel only ever sees a fingerprint of it.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

/** OpenAI-compatible chat base the browser traffic uses (magpie-dumate verified). */
export const CLOUD_GATEWAY_BASE = 'https://dumate-svc.baidu.com/gateway/apis/v1'

/** Console origin that mints the gateway token. */
export const CLOUD_CONSOLE_ORIGIN = 'https://console.bce.baidu.com'

/** Cookie -> gateway token exchange. GET, cookie header only. */
const TOKEN_PATH = '/api/dumate/app/token/get'

/** Server-side token lifetime; the reply usually carries its own expiry. */
const TOKEN_TTL_MS = 14 * 60 * 60 * 1000

/** Refresh this long before expiry so a chat never races a dead token. */
const TOKEN_MARGIN_MS = 5 * 60 * 1000

/** The desktop client's own fingerprint; the console expects a known shape. */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 DuMate/1.0.93 Chrome/150.0.0.0 Electron/43.1.1 Safari/537.36'

/**
 * The console API needs at least this alongside the visible cookies; the
 * httpOnly session cookie is what actually authenticates (matrix-tested
 * upstream by magpie-dumate). A paste without it can never work, so say so at
 * save time instead of at the first chat.
 */
const REQUIRED_COOKIE = 'bce-sessionid'

/** Raised for anything the panel should show as a sentence, not a stack. */
export class CloudError extends Error {
  /**
   * @param {string} code - stable machine code: 'no-cookie', 'bad-cookie', 'login-expired', 'token', 'network', 'timeout'.
   * @param {string} message - sentence for the panel.
   * @param {unknown} [cause]
   */
  constructor(code, message, cause) {
    super(message)
    this.name = 'CloudError'
    this.code = code
    this.cause = cause
  }
}

function dataDir() {
  const home = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
  return path.join(home, 'dumate-gateway')
}

function cloudFile() {
  return path.join(dataDir(), 'cloud.json')
}

/**
 * Parse a pasted "name=value; name2=value2" header into cookie pairs.
 * DevTools copies carry no domain info; every host this module calls is a
 * *.baidu.com subdomain, so the whole header is sent as-is.
 *
 * @param {string} raw
 * @returns {{cookie: string, names: string[]}}
 */
export function parseCookieString(raw) {
  const parts = []
  const names = []
  for (const part of String(raw ?? '').split(/;\s*/)) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const name = part.slice(0, idx).trim()
    let value = part.slice(idx + 1).trim()
    if (name === '' || value === '') continue
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) value = value.slice(1, -1)
    names.push(name)
    parts.push(`${name}=${value}`)
  }
  return { cookie: parts.join('; '), names }
}

/** Short, stable, non-reversible id for the panel: proves "a cookie is set". */
export function cookieFingerprint(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex').slice(0, 12)
}

/** @returns {string | null} the stored raw cookie header, or null. */
export function loadCookie() {
  try {
    const parsed = JSON.parse(fs.readFileSync(cloudFile(), 'utf8'))
    return typeof parsed?.cookie === 'string' && parsed.cookie !== '' ? parsed.cookie : null
  } catch {
    return null
  }
}

/** How many cookie pairs are stored; the panel shows the count, never a value. */
export function storedCookieNames() {
  const raw = loadCookie()
  return raw === null ? 0 : parseCookieString(raw).names.length
}

/**
 * Validate and store one pasted cookie header.
 *
 * @param {string} raw
 * @returns {{fingerprint: string, names: number}} what the panel may show.
 */
export function saveCookie(raw) {
  const { cookie, names } = parseCookieString(raw)
  if (cookie === '') throw new CloudError('bad-cookie', 'That does not look like a cookie header (expected "name=value; name2=value2").')
  if (!names.includes(REQUIRED_COOKIE)) {
    throw new CloudError('bad-cookie',
      `The paste is missing ${REQUIRED_COOKIE}. Copy the whole Cookie request header from DevTools -> Network; httpOnly cookies are not in document.cookie.`)
  }
  try {
    fs.mkdirSync(dataDir(), { recursive: true })
    const file = cloudFile()
    fs.writeFileSync(file, JSON.stringify({ version: 1, cookie, savedAt: new Date().toISOString() }, null, 2) + '\n')
    try {
      fs.chmodSync(file, 0o600)
    } catch {
      // Windows ACLs are not POSIX bits; the profile directory is already private.
    }
  } catch (error) {
    throw new CloudError('no-cookie', `Could not store the cookie: ${error instanceof Error ? error.message : String(error)}`, error)
  }
  return { fingerprint: cookieFingerprint(cookie), names: names.length }
}

/** Forget the stored cookie (and with it any cached token). */
export function clearCookie() {
  try {
    fs.rmSync(cloudFile(), { force: true })
  } catch {
    // Nothing stored is nothing to clear.
  }
}

/**
 * The gateway-token single-flight: one in-flight exchange per cookie, cached
 * until five minutes before expiry. Lazy -- nothing runs on a timer; a chat
 * request that finds a stale token pays the one GET.
 *
 * @param {object} [options]
 * @param {typeof globalThis.fetch} [options.fetchImpl]
 * @param {() => string | null} [options.cookie] - defaults to the stored file.
 * @param {string} [options.consoleOrigin]
 * @param {number} [options.timeoutMs]
 */
export function createCloudToken(options = {}) {
  const {
    fetchImpl = globalThis.fetch,
    cookie = loadCookie,
    consoleOrigin = CLOUD_CONSOLE_ORIGIN,
    timeoutMs = 20000,
  } = options

  /** @type {{token: string, expiresAt: number} | null} */
  let cached = null
  /** @type {Promise<string> | null} */
  let pending = null
  let cachedFor = ''

  /** Drop the cache so the next chat re-exchanges (after a new paste, or a 401). */
  function invalidate() {
    cached = null
    pending = null
    cachedFor = ''
  }

  /** What the panel shows without spending a request: is a token minted, until when. */
  function peek() {
    if (cached === null || Date.now() >= cached.expiresAt) return null
    return { expiresAt: cached.expiresAt }
  }

  /**
   * @param {AbortSignal} [signal]
   * @returns {Promise<string>} a bearer token valid for at least the margin.
   */
  function token(signal) {
    const header = cookie()
    if (typeof header !== 'string' || header === '') {
      return Promise.reject(new CloudError('no-cookie',
        "No cloud cookie is stored. Paste the DuMate console Cookie header into the panel's Cloud card first."))
    }
    if (cached !== null && cachedFor === header && Date.now() < cached.expiresAt - TOKEN_MARGIN_MS) {
      return Promise.resolve(cached.token)
    }
    if (pending !== null && cachedFor === header) return pending

    cachedFor = header
    pending = exchange(header, signal)
      .then(next => {
        cached = next
        return next.token
      })
      .finally(() => {
        pending = null
      })
    return pending
  }

  async function exchange(header, signal) {
    let response
    try {
      response = await fetchImpl(`${consoleOrigin}${TOKEN_PATH}`, {
        headers: {
          Cookie: header,
          'User-Agent': UA,
          Accept: 'application/json',
          Referer: `${consoleOrigin}/`,
        },
        // Never follow a redirect with the cookie attached: an expired session
        // answers as a 302 to the login page, and that redirect IS the verdict.
        redirect: 'manual',
        signal: signal ?? AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new CloudError('timeout', 'The DuMate console did not answer in time.', error)
      }
      throw new CloudError('network', `Could not reach the DuMate console: ${error instanceof Error ? error.message : String(error)}`, error)
    }

    if (response.status >= 300 && response.status < 400) {
      throw new CloudError('login-expired', 'DuMate sign-in expired (the console redirected to its login page). Paste a fresh Cookie header.')
    }

    const text = await response.text().catch(() => '')
    let payload = null
    try {
      payload = JSON.parse(text)
    } catch {
      // An HTML login page arrives as HTTP 200 with a document body.
    }
    if (payload === null || typeof payload !== 'object') {
      if (/<!DOCTYPE|<html|登录|login/i.test(text.slice(0, 500))) {
        throw new CloudError('login-expired', 'DuMate sign-in expired (the console answered with its login page). Paste a fresh Cookie header.')
      }
      throw new CloudError('token', `Token exchange answered HTTP ${response.status} with a non-JSON body.`)
    }
    if (payload.code !== 0) {
      const message = typeof payload.message === 'string' ? payload.message : ''
      if (/登录|重新登录|login/i.test(message)) {
        throw new CloudError('login-expired', `DuMate sign-in expired: ${message}`)
      }
      throw new CloudError('token', `Token exchange failed (code=${payload.code}): ${message || 'no message'}`)
    }

    const value = String(payload.result?.token ?? '')
    if (value === '') throw new CloudError('token', 'The console returned no gateway token.')
    const parsedExpiry = typeof payload.result?.expired_at === 'string' ? Date.parse(payload.result.expired_at) : NaN
    const expiresAt = Number.isFinite(parsedExpiry) && parsedExpiry > Date.now()
      ? parsedExpiry
      : Date.now() + TOKEN_TTL_MS
    return { token: value, expiresAt }
  }

  return { token, invalidate, peek }
}
