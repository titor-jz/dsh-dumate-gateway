// Same-origin route for the panel's points card.
//
// Two actions, both explicit:
//   GET  /api/dumate-gateway/points            balance + today's check-in state
//   POST /api/dumate-gateway/points  {action:'checkin'}   claim today's bonus
//
// The GET is what the panel polls; it never grants anything. The POST is the
// only thing that claims, and it runs only when a person presses "Check in" —
// or once at headless start, from index.js, when `points.autoCheckIn` is on.
export const POINTS_PATH = '/api/dumate-gateway/points'

/**
 * @param {object} options
 * @param {ReturnType<import('../upstream/points.js').createPoints> | null} options.points
 */
export function createPointsHandler({ points = null } = {}) {
  return async function handlePoints(request) {
    if (points === null) {
      return json(503, {
        ok: false,
        error: 'points_disabled',
        message: 'The points card is off for this plugin row. Remove `points.enabled: false` to turn it back on.',
        quota: null,
        login: null,
      })
    }

    if (request.method === 'POST') {
      let body = null
      try {
        body = await request.json()
      } catch {
        // A bare POST means "check in": that is the only write this route has.
      }
      const action = typeof body?.action === 'string' ? body.action : 'checkin'
      if (action !== 'checkin') {
        return json(400, { ok: false, error: 'unknown_action', message: `Unknown points action "${action}".` })
      }
      const claim = await points.checkIn()
      return json(claim.ok === true ? 200 : 502, claim)
    }

    return json(200, await points.status())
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
