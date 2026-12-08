// Headless console-session renewal for the daily check-in.
//
// The console session the desktop app stores expires on its own schedule, and
// only a real browser context renews it: loading console.bce.baidu.com with the
// stored passport cookies lets the page run its own silent SSO refresh, which
// mints fresh console-session cookies (bce-sessionid, bce-passport-stoken, …).
//
// So this module drives one system Chrome, headless, with a throwaway profile:
// inject the stored cookies, load the console once, wait for the SPA to settle,
// harvest the live jar, kill the browser, delete the profile. No desktop app,
// no window, nothing persistent. Cookie values never leave this machine.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CONSOLE_ORIGIN, CONSOLE_HOST, PointsError, cookieAppliesToHost, dropExpiredCookies, readCookieList } from './points.js'

/** Well-known Chrome/Edge install locations, in preference order. */
const CHROME_CANDIDATES = [
  String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`,
  String.raw`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
  String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`,
  String.raw`C:\Program Files\Microsoft\Edge\Application\msedge.exe`,
]

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Find a Chromium binary to drive. Explicit config wins; otherwise the first
 * well-known path that exists. Throws a sentence when nothing is found.
 *
 * @param {string | null} [configured]
 * @param {{existsSync?: (p: string) => boolean}} [io]
 */
export function resolveChromePath(configured = null, io = {}) {
  const exists = io.existsSync ?? defaultExists
  if (typeof configured === 'string' && configured !== '') {
    if (exists(configured)) return configured
    throw new PointsError('no-chrome',
      `points.chromePath is set to "${configured}", but that file does not exist.`)
  }
  for (const candidate of CHROME_CANDIDATES) {
    if (exists(candidate)) return candidate
  }
  throw new PointsError('no-chrome',
    'No Chrome or Edge installation was found, so the console session cannot be renewed headlessly. Set points.chromePath to the browser executable.')
}

/** @param {string} p */
function defaultExists(p) {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

/**
 * Renew the console session with one headless browser pass.
 *
 * @param {object} options
 * @param {string} options.appDataDir - where the desktop app stores auth.json/.cookie-key
 * @param {string} [options.chromePath] - explicit browser executable
 * @param {string} [options.origin] - console origin (default CONSOLE_ORIGIN)
 * @param {number} [options.settleMs] - how long to let the SPA run its SSO refresh
 * @param {(origin: string, path: string, options: any) => Promise<import('./points.js').ConsoleReply>} [options.request]
 *   injected console request, for tests; defaults to points.js consoleRequest
 * @param {{info?: Function, warn?: Function} | null} [options.logger]
 * @returns {Promise<{cookie: string, csrftoken: string}>} the live jar as credentials
 */
export async function refreshSession(options) {
  const {
    appDataDir,
    chromePath = null,
    origin = CONSOLE_ORIGIN,
    settleMs = 12000,
    logger = null,
  } = options ?? {}

  const stored = readCookieList(appDataDir)
  const exe = resolveChromePath(chromePath)

  // A free ephemeral debug port: bind 0, read the port, close.
  const port = await freePort()
  const profile = mkdtempSync(join(tmpdir(), 'dumate-refresh-'))

  const chrome = spawn(exe, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-blink-features=AutomationControlled',
    '--disable-gpu',
    '--no-sandbox',
    'about:blank',
  ], { stdio: 'ignore' })

  /** @type {WebSocket | null} */
  let ws = null
  try {
    const endpoint = await waitForDebugger(port, 20000)
    ws = await openSocket(endpoint.webSocketDebuggerUrl)
    const send = cdp(ws)

    const target = await send('Target.createTarget', { url: 'about:blank' })
    const targetId = target.result.targetId
    const attached = await send('Target.attachToTarget', { targetId, flatten: true })
    const sessionId = attached.result.sessionId

    await send('Network.enable', {}, sessionId)
    await send('Network.setCookies', { cookies: toCdpCookies(stored) }, sessionId)
    await send('Page.enable', {}, sessionId)
    await send('Page.navigate', { url: origin + '/' }, sessionId)

    // Let the console SPA run its silent SSO refresh against the passport cookies.
    await sleep(settleMs)

    const live = await send('Network.getCookies', { urls: [origin + '/'] }, sessionId)
    const jar = live.result?.cookies ?? []
    if (jar.length === 0) {
      throw new PointsError('refresh-empty',
        'The headless browser came back with no cookies, so the session could not be renewed.')
    }
    const credentials = credentialsFromJar(jar)
    logger?.info?.('[dumate-gateway] headless session refresh finished')
    return credentials
  } catch (error) {
    throw error instanceof PointsError
      ? error
      : new PointsError('refresh-failed',
          `Could not renew the DuMate session headlessly: ${error instanceof Error ? error.message : String(error)}`, error)
  } finally {
    try { ws?.close() } catch {}
    try { chrome.kill() } catch {}
    try { rmSync(profile, { recursive: true, force: true }) } catch {}
  }
}

/** Ask the OS for a free TCP port. @returns {Promise<number>} */
async function freePort() {
  const net = await import('node:net')
  return await new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

/** Poll the headless browser's /json/version until it answers. */
async function waitForDebugger(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let lastError = null
  while (Date.now() < deadline) {
    try {
      const reply = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (reply.ok) {
        const json = await reply.json()
        if (typeof json.webSocketDebuggerUrl === 'string') return json
      }
    } catch (error) {
      lastError = error
    }
    await sleep(250)
  }
  throw new PointsError('no-browser',
    `The headless browser did not come up on port ${port}.`, lastError ?? undefined)
}

/** Open a WebSocket and resolve once it is ready. */
function openSocket(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    socket.addEventListener('open', () => resolve(socket), { once: true })
    socket.addEventListener('error', () => reject(new Error('CDP WebSocket error')), { once: true })
  })
}

/**
 * Minimal CDP command sender over one WebSocket. Resolves with the frame for
 * each id; a `flatten: true` session id routes commands to that target.
 * @param {WebSocket} ws
 */
function cdp(ws) {
  let id = 0
  /** @type {Map<number, (frame: any) => void>} */
  const pending = new Map()
  ws.addEventListener('message', event => {
    let frame
    try {
      frame = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data))
    } catch {
      return
    }
    if (typeof frame.id === 'number' && pending.has(frame.id)) {
      pending.get(frame.id)(frame)
      pending.delete(frame.id)
    }
  })
  return (method, params = {}, sessionId = undefined) => new Promise((resolve, reject) => {
    const nextId = ++id
    pending.set(nextId, frame => {
      if (frame.error) reject(new Error(`${method}: ${frame.error.message ?? 'CDP error'}`))
      else resolve(frame)
    })
    const payload = { id: nextId, method, params }
    if (sessionId !== undefined) payload.sessionId = sessionId
    ws.send(JSON.stringify(payload))
  })
}

/**
 * Map the app's stored cookie records onto the CDP Network.setCookies shape.
 * @param {any[]} stored
 */
function toCdpCookies(stored) {
  return stored.map(cookie => ({
    name: String(cookie?.name ?? ''),
    value: String(cookie?.value ?? ''),
    domain: String(cookie?.domain ?? ''),
    path: String(cookie?.path ?? '/'),
    secure: cookie?.secure === true,
    httpOnly: cookie?.httpOnly === true,
    sameSite: typeof cookie?.sameSite === 'string' ? cookie.sameSite : 'None',
    expires: typeof cookie?.expirationDate === 'number' ? cookie.expirationDate : -1,
  })).filter(cookie => cookie.name !== '' && cookie.domain !== '')
}

/**
 * Build the console credentials (Cookie header + csrftoken) from a live jar.
 * Mirrors points.js credentialsFromCookies but for the browser's cookie shape:
 * the same domain and expiry filter, so a foreign-domain duplicate cannot ride
 * along into the retried claim.
 * @param {any[]} jar
 * @param {string} [hostname]
 * @returns {{cookie: string, csrftoken: string}}
 */
export function credentialsFromJar(jar, hostname = CONSOLE_HOST) {
  const parts = []
  let csrftoken = ''
  for (const cookie of dropExpiredCookies(jar)) {
    if (!cookieAppliesToHost(cookie, hostname)) continue
    const name = typeof cookie?.name === 'string' ? cookie.name : ''
    if (name === '') continue
    const bare = String(cookie?.value ?? '').replace(/^["']+|["']+$/g, '')
    if (name === 'bce-user-info') csrftoken = bare
    parts.push(`${name}=${/[:|;=\s]/.test(bare) ? `"${bare}"` : bare}`)
  }
  return { cookie: parts.join('; '), csrftoken }
}
