/**
 * Regenerate models.cloud.json from a desktop DuMate install.
 *
 * Cloud mode on a phone has no desktop state file, so it needs a committed
 * snapshot of the model table to feed the picker. Run this on any machine that
 * still has the desktop app (or its config), and commit the result:
 *
 *   node tools/snapshot-cloud-models.mjs
 *
 * It reads the live opencode.json exactly the way discovery.js does, keeps the
 * existing note, refreshes asOf, and rewrites the package-root models.cloud.json
 * with the same 2-space shape. It refuses to write an empty table.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { liveConfigPath } from '../src/upstream/discovery.js'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const snapshotPath = path.join(repoRoot, 'models.cloud.json')

const configPath = liveConfigPath()
if (configPath === null) {
  console.error('No desktop DuMate config found (looked in the standard qianfan_desk_xdg state roots).')
  console.error('Run this on a machine that has the desktop app, or point DUMATE_OPENCODE_CONFIG at one.')
  process.exit(1)
}

const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'))
const provider = raw?.provider?.QianfanPersonalQuota
  ?? Object.values(raw?.provider ?? {})[0]
const models = provider?.models
if (models === null || typeof models !== 'object' || Object.keys(models).length === 0) {
  console.error(configPath + ' has no provider.QianfanPersonalQuota.models; refusing to write an empty snapshot.')
  process.exit(1)
}

// Preserve the committed note (it explains the file's purpose); refresh asOf.
let note = 'Snapshot of provider.QianfanPersonalQuota.models from a desktop qianfan opencode.json. Fallback catalog for cloud mode when no desktop app is installed (e.g. on a phone). Regenerate with tools/snapshot-cloud-models.mjs.'
let prevAsOf = null
try {
  const prev = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'))
  if (typeof prev.note === 'string' && prev.note !== '') note = prev.note
  if (typeof prev.asOf === 'string') prevAsOf = prev.asOf
} catch {
  // First run: the defaults above stand.
}

const asOf = new Date().toISOString().slice(0, 10)
const next = { asOf, note, models }
fs.writeFileSync(snapshotPath, JSON.stringify(next, null, 2) + '\n')

const count = Object.keys(models).length
console.log('Wrote ' + snapshotPath + ': ' + count + ' models from ' + configPath + ' (asOf ' + asOf + (prevAsOf !== null && prevAsOf !== asOf ? ', was ' + prevAsOf : '') + ').')
console.log('Commit it: git add models.cloud.json && git commit -m "chore: refresh cloud model snapshot"')
