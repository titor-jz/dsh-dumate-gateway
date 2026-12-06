/**
 * Locate the DuMate desktop app's live model catalog.
 *
 * DuMate writes its opencode configuration into a hashed directory on every
 * launch, and the backend port is embedded in that file's `baseURL`. Reading
 * it is therefore the only reliable way to find a running instance: the port
 * changes from launch to launch and nothing about it is stable.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CLOUD_GATEWAY_BASE } from './cloud.js'

const CACHE_TTL_MS = 2000

/**
 * DuMate's catalog mixes user-facing chat models with its own plumbing: routing
 * helpers, validators, embeddings, an OCR endpoint and an auto-router with six
 * L0/L1/L2 variants. None of those are useful in a model picker, so the default
 * view is curated. `models.mode: 'all'` shows the raw table, and `models.exclude`
 * hides further keys by substring.
 */
const CURATED_HIDDEN = [
  /^model-/, // internal capability models: routing, aiassist, validate, gui-use, ...
  /^dm-auto-model\//, // auto-router variants share one purpose and differ only by level
  /^llm-mock$/i,
  /^qianfan-ocr$/i,
  /^dumate-image/i,
  /embedding/i,
  /rerank/i,
]

let cache = { at: 0, value: null }

/**
 * A base URL that wins over the live state file.
 *
 * Headless mode starts the backend on ports this plugin chose, so the file the
 * desktop app wrote points at a dead port. The override lets the catalog keep
 * coming from that file — which is where the model table lives — while requests
 * go to the instance we started.
 */
let baseURLOverride = null

/**
 * Cloud mode: `{ token }` where token is an async thunk minting the gateway
 * bearer from a stored cookie. When set, the catalog comes from the cloud
 * snapshot (or the live desktop file, if one exists) and requests go straight
 * to the server-side gateway -- no local proxy, no reachability probe of one.
 */
let cloudMode = null

export function setCloudMode(mode) {
  cloudMode = typeof mode?.token === 'function' ? { token: mode.token } : null
  cache = { at: 0, value: null }
}

export function setBaseURLOverride(url) {
  if (url === baseURLOverride) return
  baseURLOverride = typeof url === 'string' && url !== '' ? url : null
  cache = { at: 0, value: null }
}

export function clearBaseURLOverride() {
  setBaseURLOverride(null)
}

/** Force the next read to hit the file again. */
export function invalidateCatalog() {
  cache = { at: 0, value: null }
}

/** Where DuMate keeps per-install state: `%APPDATA%\qianfan-desktop-app\qianfan_desk_xdg\<hash>`. */
export function stateRoots() {
  const appData = process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming')
  const root = join(appData, 'qianfan-desktop-app', 'qianfan_desk_xdg')
  try {
    return readdirSync(root).map(name => join(root, name, 'config', 'opencode', 'opencode.json'))
  } catch {
    return []
  }
}

/** The newest `opencode.json` a DuMate launch left behind, or `null` when the app never ran. */
export function liveConfigPath(roots = stateRoots()) {
  if (process.env.DUMATE_OPENCODE_CONFIG) return process.env.DUMATE_OPENCODE_CONFIG
  let newest = null
  for (const path of roots) {
    try {
      const stat = statSync(path)
      if (!newest || stat.mtimeMs > newest.mtimeMs) newest = { path, mtimeMs: stat.mtimeMs }
    } catch {
      // A candidate that disappeared between listing and stat is simply not live.
    }
  }
  return newest?.path ?? null
}

/**
 * Read the live catalog.
 *
 * @param {{force?: boolean, mode?: 'curated' | 'all', exclude?: string[]}} [options]
 * @returns {null | {
 *   configPath: string,
 *   baseURL: string,
 *   fileBaseURL: string | null,
 *   apiKey: string | null,
 *   models: Array<{id: string, name: string, inputModalities: string[], contextWindow?: number, maxTokens?: number}>,
 * }}
 */
export function readCatalog({ force = false, mode = 'curated', exclude = [] } = {}) {
  const raw = loadRaw({ force })
  if (raw === null) return null
  const models = curateEntries(raw.entries, { mode, exclude })
  return {
    configPath: raw.configPath,
    baseURL: raw.baseURL,
    fileBaseURL: raw.fileBaseURL,
    apiKey: raw.apiKey,
    models,
    ...(raw.cloud === true ? { cloud: true } : {}),
  }
}

/** Parse the live file into key→model entries; cached briefly because the picker asks often. */
function loadRaw({ force = false } = {}) {
  const now = Date.now()
  if (!force && cache.value !== null && now - cache.at < CACHE_TTL_MS) return cache.value

  if (cloudMode !== null) return loadCloudRaw(now)

  const configPath = liveConfigPath()
  if (configPath === null) {
    cache = { at: now, value: null }
    return null
  }

  let json
  try {
    json = JSON.parse(readFileSync(configPath, 'utf8'))
  } catch {
    cache = { at: now, value: null }
    return null
  }

  const provider = json?.provider?.QianfanPersonalQuota ?? Object.values(json?.provider ?? {})[0]
  // Two distinct URLs: what the desktop app last wrote into its state file (the
  // only pointer to a running app) and what requests actually go to (which the
  // headless override may redirect to a backend this plugin started).
  const fileBaseURL = normalizeBaseURL(provider?.options?.baseURL)
  const baseURL = normalizeBaseURL(process.env.DUMATE_HOST_URL ?? baseURLOverride ?? provider?.options?.baseURL)
  if (baseURL === null) {
    cache = { at: now, value: null }
    return null
  }

  const apiKey = typeof provider?.options?.apiKey === 'string' && provider.options.apiKey !== 'nokey'
    ? provider.options.apiKey
    : null

  // Keep the raw entries; the curated view is applied per call so that
  // `models.mode` can change without re-reading the file.
  const entries = Object.entries(provider?.models ?? {}).map(([key, model]) => ({
    key,
    model,
    preferred: typeof model?.id === 'string' && model.id !== '' ? model.id : key,
  }))

  const value = { configPath, baseURL, fileBaseURL, apiKey, entries }
  cache = { at: now, value }
  return value
}

/**
 * Turn raw catalog entries into picker rows.
 *
 * The harness requires unique model ids, but a catalog may alias two keys to one
 * upstream id (DuMate ships `glm-5` and `model-text` both naming `model-text`).
 * Entries that name themselves keep their id; aliases fall back to their unique
 * key, which the proxy accepts as well. Hiding a self-named key first lets the
 * alias take the nicer id: with `model-text` hidden, `glm-5` becomes the row whose
 * id is `model-text` and whose label is `Glm 5`.
 *
 * @param {Array<{key: string, model: unknown, preferred: string}>} entries
 * @param {{mode?: 'curated' | 'all', exclude?: string[]}} [options]
 */
export function curateEntries(entries, { mode = 'curated', exclude = [] } = {}) {
  const needles = exclude.filter(value => typeof value === 'string' && value !== '')
  const visible = mode === 'all'
    ? entries
    : entries.filter(entry => !CURATED_HIDDEN.some(pattern => pattern.test(entry.key))
      && !needles.some(needle => entry.key.toLowerCase().includes(needle.toLowerCase())))

  // Never strand the picker: if curation hid everything, show the raw table.
  const kept = visible.length > 0 ? visible : entries

  const models = []
  const used = new Set()
  for (const { key, model, preferred } of kept) {
    if (preferred === key) {
      used.add(key)
      models.push(modelEntry(key, model, key))
    }
  }
  for (const { key, model, preferred } of kept) {
    if (preferred === key) continue
    const id = used.has(preferred) ? key : preferred
    if (used.has(id)) continue
    used.add(id)
    models.push(modelEntry(id, model, key))
  }
  return models
}

/** One catalog row in the plugin's own vocabulary. */
function modelEntry(id, model, key) {
  return {
    id,
    name: humanize(key),
    inputModalities: modalities(model?.modalities?.input),
    contextWindow: positive(model?.limit?.input ?? model?.limit?.context),
    maxTokens: positive(model?.limit?.output),
  }
}

/**
 * The cloud catalog: models from the live desktop file when one exists (same
 * table the proxy serves), otherwise from the bundled snapshot; the base URL is
 * always the server-side gateway and the api key is always the token thunk.
 * A missing cookie does NOT hide the catalog: the picker still lists models and
 * the first chat fails with a clear 'no-cookie' AUTH message instead.
 */
function loadCloudRaw(now) {
  const source = cloudCatalogSource()
  if (source === null) {
    cache = { at: now, value: null }
    return null
  }
  const entries = Object.entries(source.models).map(([key, model]) => ({
    key,
    model,
    preferred: typeof model?.id === 'string' && model.id !== '' ? model.id : key,
  }))
  const value = {
    configPath: source.configPath,
    baseURL: CLOUD_GATEWAY_BASE,
    fileBaseURL: null,
    apiKey: cloudMode.token,
    entries,
    cloud: true,
  }
  cache = { at: now, value }
  return value
}

/** Live desktop model table if present, else the bundled models.cloud.json. */
function cloudCatalogSource() {
  const configPath = liveConfigPath()
  if (configPath !== null) {
    try {
      const json = JSON.parse(readFileSync(configPath, 'utf8'))
      const provider = json?.provider?.QianfanPersonalQuota ?? Object.values(json?.provider ?? {})[0]
      const models = provider?.models
      if (models !== null && typeof models === 'object' && Object.keys(models).length > 0) {
        return { configPath, models }
      }
    } catch {
      // A corrupt live file falls through to the snapshot.
    }
  }
  try {
    const snapshotPath = fileURLToPath(new URL('../../models.cloud.json', import.meta.url))
    const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'))
    if (snapshot?.models !== null && typeof snapshot.models === 'object' && Object.keys(snapshot.models).length > 0) {
      return { configPath: snapshotPath, models: snapshot.models }
    }
  } catch {
    // No snapshot shipped or unreadable: cloud mode has no catalog.
  }
  return null
}

const PROXY_PATH = '/api/qianfanproxy/v1'

/**
 * Accept both shapes of a host address — the bare origin callers put in
 * `DUMATE_HOST_URL`, and the full proxy URL the config file carries — and always
 * return the proxy base. They are not interchangeable: the origin alone points
 * requests at `/chat/completions` on the app server, which answers 401.
 *
 * @param {string | null | undefined} url
 * @returns {string | null}
 */
export function normalizeBaseURL(url) {
  if (typeof url !== 'string' || url === '') return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    const path = parsed.pathname.replace(/\/+$/, '')
    if (path === '') return `${parsed.origin}${PROXY_PATH}`
    return `${parsed.origin}${path}`
  } catch {
    return null
  }
}

/** Keep only the modalities the harness models today; `video` has no harness equivalent. */
function modalities(input) {
  if (!Array.isArray(input)) return ['text']
  const mapped = input.flatMap(value => (value === 'image' ? ['image'] : value === 'text' ? ['text'] : []))
  return mapped.length === 0 ? ['text'] : [...new Set(mapped)]
}

function positive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

/** `deepseek-v41-flash` → `Deepseek V41 Flash`; `dm-auto-model/text.L1` → `Dm Auto Model / Text L1`. */
function humanize(key) {
  return key
    .replace(/[\/.]+/g, ' ')
    .split(/[\s-_]+/)
    .filter(Boolean)
    .map(part => part.length <= 3 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1))
    .join(' ')
}
