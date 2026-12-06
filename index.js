// Host half: register the provider route and the loopback HTTP gateway.
import { readFileSync } from 'node:fs'
import { GatewayAdapter, PROVIDER } from './src/adapter.js'
import { startGateway } from './src/gateway/server.js'
import { invalidateCatalog, readCatalog, setBaseURLOverride, setCloudMode } from './src/upstream/discovery.js'
import { createCloudToken, loadCookie, saveCookie, clearCookie, cookieFingerprint, storedCookieNames } from './src/upstream/cloud.js'
import { createCloudHandler, CLOUD_PATH } from './src/host/cloud-route.js'
import { createHeadless } from './src/upstream/headless.js'
import { isReachable } from './src/upstream/health.js'
import { streamChatCompletion } from './src/upstream/openai-client.js'
import { createHeadlessHandler, HEADLESS_PATH } from './src/host/headless-route.js'
import { createPointsHandler, POINTS_PATH } from './src/host/points-route.js'
import { createStatusReader, statusResponse, STATUS_PATH } from './src/host/status-route.js'
import { createTryHandler, TRY_PATH } from './src/host/try-route.js'
import { createVerifyHandler, VERIFY_PATH } from './src/host/verify-route.js'
import { createPoints, defaultAppDataDir } from './src/upstream/points.js'
import { refreshSession } from './src/upstream/session-refresh.js'

export const name = 'dsh-dumate-gateway'

// Route registration needs the provider-neutral model-call service.
export const inject = ['llm']

const VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version

/**
 * @param {import('@deepseek-ai/dsh-llm').Context} ctx - host plugin context.
 * @param {Record<string, unknown> | undefined} config - the row's config.
 */
export function apply(ctx, config) {
  const settings = config ?? {}

  // Cloud mode (`upstream: 'cloud'`): no desktop app, no local proxy. One
  // pasted console cookie mints a short-lived gateway token, and chats go
  // straight to the server-side HTTPS endpoint. This is the phone install path.
  const cloudEnabled = settings.upstream === 'cloud'
  const cloudToken = cloudEnabled ? createCloudToken() : null
  if (cloudToken !== null) {
    const tokenThunk = signal => cloudToken.token(signal)
    tokenThunk.invalidate = () => cloudToken.invalidate()
    setCloudMode({ token: tokenThunk })
  } else {
    setCloudMode(null)
  }

  // Headless mode: run DuMate's two background binaries instead of the whole
  // Electron app. Opt-in, because it starts processes this plugin owns.
  const headlessConfig = settings.headless ?? {}
  const headless = !cloudEnabled && headlessConfig.enabled === true
    ? createHeadless({ config: headlessConfig, logger: ctx.logger })
    : null

  // Images arrive as durable references: only the attachment service holds the
  // bytes. Without that service the block keeps its placeholder text.
  const attachments = typeof ctx.get === 'function' ? ctx.get('attachments') ?? null : null
  const images = attachments === null ? null : imageResolver(attachments)

  const adapter = new GatewayAdapter(settings, { headless, images })
  // The registration is owned by this plugin's fiber: unloading the plugin
  // releases the route.
  ctx.effect(() => ctx.llm.registerAdapter([PROVIDER], adapter), 'dumate-gateway: llm adapter')

  // Points: the daily check-in is an HTTPS call to the console with the cookie
  // the app stored, so it does not need either backend. `autoCheckIn` (on by
  // default) claims the day when headless mode starts; the panel card can also
  // claim on demand. Both only ever claim once per day. When the stored session
  // has expired, `autoRefreshSession` (on by default) renews it with one
  // headless browser pass instead of asking for the desktop app.
  const pointsConfig = settings.points ?? {}
  const pointsAppDataDir = typeof pointsConfig.appDataDir === 'string'
    ? pointsConfig.appDataDir
    : defaultAppDataDir()
  const points = pointsConfig.enabled === false
    ? null
    : createPoints({
      appDataDir: pointsAppDataDir,
      refreshSession: pointsConfig.autoRefreshSession === false
        ? null
        : () => refreshSession({
          appDataDir: pointsAppDataDir,
          chromePath: typeof pointsConfig.chromePath === 'string' ? pointsConfig.chromePath : null,
          logger: ctx.logger,
        }),
      logger: ctx.logger,
    })
  const autoCheckIn = points !== null && pointsConfig.autoCheckIn !== false
  const checkInAfterStart = () => {
    if (!autoCheckIn) return
    // Fire and forget: a points failure must never fail the start.
    points.ensureCheckedIn().catch(error => {
      ctx.logger?.warn?.(`[dumate-gateway] check-in failed: ${error instanceof Error ? error.message : String(error)}`)
    })
  }

  // The sidebar panel fetches its status from the page's own origin: a request
  // to 127.0.0.1:7321 is cross-origin and the page may refuse it, while the
  // shared `/api` channel only answers the owner peer. `connection` is an
  // optional service, so inject it instead of declaring it in `inject`.
  const status = createStatusReader({
    version: VERSION,
    modelsMode: adapter.modelsMode,
    modelsExclude: adapter.modelsExclude,
    headless,
    cloud: cloudToken === null
      ? null
      : {
        enabled: true,
        cookie: () => {
          const raw = loadCookie()
          return raw === null ? null : { fingerprint: cookieFingerprint(raw), names: storedCookieNames() }
        },
      },
  })
  ctx.inject(['connection'], inner => {
    inner.effect(() => inner.connection.fetch.register({
      path: STATUS_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: statusResponse(status),
    }), 'dumate-gateway: status route')

    // One small completion on demand, for the panel's "try it" box. This is the
    // only route that spends quota, and it only runs when a person presses send.
    const tryHandler = createTryHandler({
      modelsMode: adapter.modelsMode,
      modelsExclude: adapter.modelsExclude,
    })
    inner.effect(() => inner.connection.fetch.register({
      path: TRY_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: tryHandler,
    }), 'dumate-gateway: try route')

    // Model verification: GET reads stored results, POST sweeps the whole
    // catalog once. Like `try`, it spends quota, so it only runs on a press.
    const verifyHandler = createVerifyHandler({
      modelsExclude: adapter.modelsExclude,
      logger: ctx.logger,
      // The host publishes this channel after its own topology commits;
      // emitting it makes observers (the model picker) re-read `listModels`,
      // which now hides the ids the run proved unreachable.
      onFinished: () => ctx.events?.emit?.('llm/adapters-updated'),
    })
    inner.effect(() => inner.connection.fetch.register({
      path: VERIFY_PATH,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: verifyHandler,
    }), 'dumate-gateway: verify route')

    // Points: GET reads the balance and today's state, POST claims the bonus.
    if (points !== null) {
      const pointsHandler = createPointsHandler({ points })
      inner.effect(() => inner.connection.fetch.register({
        path: POINTS_PATH,
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        fetch: pointsHandler,
      }), 'dumate-gateway: points route')
    }

    // Cloud card: paste the console cookie, see its fingerprint, forget it.
    // Registered only in cloud mode -- on a desktop install the card would have
    // nothing to drive.
    if (cloudToken !== null) {
      const cloudHandler = createCloudHandler({
        cloud: cloudToken,
        loadCookie,
        saveCookie,
        clearCookie,
        fingerprint: cookieFingerprint,
        storedNames: storedCookieNames,
      })
      inner.effect(() => inner.connection.fetch.register({
        path: CLOUD_PATH,
        methods: ['GET', 'POST', 'DELETE'],
        requestBody: 'buffered',
        fetch: cloudHandler,
      }), 'dumate-gateway: cloud route')
    }

    if (headless !== null) {
      const headlessHandler = createHeadlessHandler({ headless, onStarted: checkInAfterStart })
      inner.effect(() => inner.connection.fetch.register({
        path: HEADLESS_PATH,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: headlessHandler,
      }), 'dumate-gateway: headless route')
    }
  })

  // Reuse a headless backend that is still running (DSH restarted while it
  // served): adopting it starts nothing, it only points requests at ports that
  // already answer. The desktop app, when alive, still wins over it.
  if (headless !== null) {
    ctx.effect(() => {
      let closed = false
      headless.status()
        .then(async state => {
          if (closed || state.running !== true) return
          const catalog = readCatalog({ mode: 'all' })
          if (catalog !== null && await isReachable(catalog.baseURL)) return
          setBaseURLOverride(state.baseURL)
          invalidateCatalog()
          ctx.logger?.info?.('[dumate-gateway] adopted the headless backend at ' + state.baseURL)
        })
        .catch(() => {})
      return () => {
        closed = true
      }
    }, 'dumate-gateway: adopt running headless')
  }

  // Starting is opt-in: `headless.autoStart: true` is the only thing that lets
  // a page load launch the two binaries. Without it, only the panel button (or
  // an explicit route call) starts them.
  if (headless !== null) {
    ctx.effect(() => {
      let closed = false
      const autoStart = headlessConfig.autoStart === true
      if (autoStart) {
        headless.ensure()
          .then(baseURL => {
            if (closed) return
            if (typeof baseURL === 'string') {
              setBaseURLOverride(baseURL)
              ctx.logger?.info?.(`[dumate-gateway] headless DuMate is serving ${baseURL}`)
              checkInAfterStart()
            } else {
              ctx.logger?.info?.('[dumate-gateway] headless mode is on; the desktop app answered first, so nothing was started')
            }
          })
          .catch(error => {
            ctx.logger?.warn?.(`[dumate-gateway] headless start failed: ${error instanceof Error ? error.message : String(error)}`)
          })
      }
      return () => {
        closed = true
        // Off by default: a DSH restart should not kill a backend the user is
        // using. `headless.stopOnUnload: true` opts into tying their lifetimes.
        if (headlessConfig.stopOnUnload === true) headless.stop()
      }
    }, 'dumate-gateway: headless mode')
  }

  const http = settings.http ?? {}
  if (http.enabled === false) return

  ctx.effect(() => {
    let closed = false
    let gateway = null

    startGateway({
      port: typeof http.port === 'number' ? http.port : 7321,
      token: typeof http.token === 'string' ? http.token : null,
      version: VERSION,
      readCatalog,
      isReachable,
      streamChatCompletion,
      logger: ctx.logger,
    })
      .then(handle => {
        if (closed) {
          handle.close()
          return
        }
        gateway = handle
        ctx.logger?.info?.(`[dumate-gateway] client gateway ready at ${handle.url}`)
      })
      .catch(error => {
        ctx.logger?.warn?.(`[dumate-gateway] http gateway failed to start: ${error instanceof Error ? error.message : String(error)}`)
      })

    return () => {
      closed = true
      gateway?.close()
    }
  }, 'dumate-gateway: http gateway')
}

/** Longest image the proxy takes inline before the request turns into a timeout. */
const MAX_IMAGE_BYTES = 4 * 1024 * 1024

/**
 * Turn one harness image block into a `data:` URL for an OpenAI image part.
 * Returns null when the ref is unusable, the bytes are missing, or the image is
 * over the inline budget, which keeps the "[image attachment]" placeholder.
 *
 * @param {{readImage: (ref: any) => Promise<{ref?: any, data?: Uint8Array} | undefined>}} attachments
 */
function imageResolver(attachments) {
  return async block => {
    const ref = block?.attachment
    if (ref === null || typeof ref !== 'object' || typeof ref.attachmentId !== 'string') return null

    const stored = await attachments.readImage(ref)
    const bytes = stored?.data instanceof Uint8Array ? stored.data : null
    if (bytes === null || bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) return null

    const mediaType = stored?.ref?.mediaType ?? ref.mediaType ?? 'image/png'
    return `data:${mediaType};base64,${Buffer.from(bytes).toString('base64')}`
  }
}
