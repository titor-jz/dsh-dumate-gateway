// Same-origin route for the panel's Cloud card.
//
// Three actions, all explicit:
//   GET    /api/dumate-gateway/cloud   is a cookie stored (fingerprint only), token state
//   POST   /api/dumate-gateway/cloud   {cookie: "..."}  store one pasted header
//   DELETE /api/dumate-gateway/cloud   forget the stored cookie
//
// The cookie never travels back: GET answers with a fingerprint and a count.
// POST runs the validation (the httpOnly session cookie must be present) and
// stores the header owner-only; a bad paste is a 400 with the reason.
export const CLOUD_PATH = '/api/dumate-gateway/cloud'

/**
 * @param {object} options
 * @param {{token: (signal?: AbortSignal) => Promise<string>, invalidate: () => void, peek: () => {expiresAt: number} | null} | null} options.cloud
 * @param {() => string | null} options.loadCookie
 * @param {(raw: string) => {fingerprint: string, names: number}} options.saveCookie
 * @param {() => void} options.clearCookie
 * @param {(raw: string) => string} options.fingerprint
 * @param {() => number} options.storedNames
 */
export function createCloudHandler({ cloud = null, loadCookie, saveCookie, clearCookie, fingerprint, storedNames }) {
  return async function handleCloud(request) {
    if (request.method === 'GET') {
      const stored = loadCookie()
      return json(200, {
        ok: true,
        cookie: stored === null ? null : { fingerprint: fingerprint(stored), names: storedNames() },
        token: cloud?.peek() ?? null,
      })
    }

    if (request.method === 'POST') {
      let body = null
      try {
        body = await request.json()
      } catch {
        return json(400, { ok: false, error: 'bad_request', message: 'POST a JSON body: {"cookie": "<the whole Cookie header>"}.' })
      }
      const raw = typeof body?.cookie === 'string' ? body.cookie : ''
      if (raw.trim() === '') {
        return json(400, { ok: false, error: 'bad_cookie', message: 'The cookie field is empty.' })
      }
      let saved
      try {
        saved = saveCookie(raw)
      } catch (error) {
        const code = typeof error?.code === 'string' ? error.code : 'bad_cookie'
        return json(400, { ok: false, error: code, message: error instanceof Error ? error.message : String(error) })
      }
      // A new credential invalidates whatever token the old one minted.
      cloud?.invalidate()
      return json(200, { ok: true, cookie: { fingerprint: saved.fingerprint, names: saved.names } })
    }

    if (request.method === 'DELETE') {
      clearCookie()
      cloud?.invalidate()
      return json(200, { ok: true, cookie: null })
    }

    return json(405, { ok: false, error: 'method_not_allowed', message: `Use GET, POST or DELETE on ${CLOUD_PATH}.` })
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
