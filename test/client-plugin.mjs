/**
 * Offline smoke test for the client half.
 *
 * Runs the browser artifact's factory against a tiny React and a recording
 * context, so a broken registration or render is caught before DSH restarts.
 */
import assert from 'node:assert/strict'

let factory = null
const storage = new Map()
globalThis.window = {
  __ModuleLoader__: {
    load({ id, factory: fn }) {
      assert.equal(id, 'dsh-dumate-gateway')
      factory = fn
    },
  },
  localStorage: {
    getItem: key => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, value),
  },
}

const React = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: initial => [initial, () => {}],
  useCallback: fn => fn,
  useRef: value => ({ current: value }),
  useEffect: () => {},
  Fragment: 'fragment',
}

// The artifact registers itself on load; the window shim above must exist first.
await import('../client.js')
assert.equal(typeof factory, 'function', 'client.js must register a lazy factory')

const module = factory(name => {
  assert.equal(name, 'react')
  return React
})

assert.deepEqual(module.inject, ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs'])

const registrations = []
const disposers = []

// The host locale service, trimmed to the three methods the panel uses. The
// dictionaries the panel registers live here so the same tree can be rendered
// in English (key fallback) and in Chinese (table hit).
let panelDictionaries = null
let activeLocale = ''
const localeListeners = new Set()
const locale = {
  register(namespace, dictionaries) {
    assert.equal(namespace, 'dumateGatewayPanel')
    panelDictionaries = dictionaries
    return () => {
      panelDictionaries = null
    }
  },
  bind(namespace) {
    assert.equal(namespace, 'dumateGatewayPanel')
    return (key, params) => {
      const table = (panelDictionaries && panelDictionaries[activeLocale]) || {}
      const text = typeof table[key] === 'string' ? table[key] : key
      return text.replace(/\{(\w+)\}/g, (match, name) => (
        params !== undefined && name in params ? String(params[name]) : match
      ))
    }
  },
  subscribe(listener) {
    localeListeners.add(listener)
    return () => {
      localeListeners.delete(listener)
    }
  },
}
const ctx = {
  effect(fn) {
    const dispose = fn()
    disposers.push(dispose)
    return dispose
  },
  sidebarRightTabs: {
    register(definition) {
      registrations.push({ kind: 'tab-type', definition })
      return () => {}
    },
  },
  slots: {
    inject(key, callback) {
      assert.equal(key, 'sidebar.right.pane.tab')
      callback()
      return () => {}
    },
    register(options, Component) {
      registrations.push({ kind: 'slot', options, Component })
      return () => {}
    },
  },
  locale,
}

module.apply(ctx)

assert.equal(registrations.length, 2)
const [type, slot] = registrations
assert.equal(type.kind, 'tab-type')
assert.equal(type.definition.id, 'dsh-dumate-gateway')
assert.equal(type.definition.kind, 'dumateGateway')
assert.equal(type.definition.priority, 'extension')
assert.ok(Array.isArray(type.definition.guide) && type.definition.guide.length === 1)
// The sidebar renders `entry.title()` and `entry.description?.()`: strings render
// fine in a type-only test but throw in the live guide and blank the whole panel.
const [guide] = type.definition.guide
assert.equal(typeof guide.title, 'function', 'guide entry title must be a function')
assert.equal(typeof guide.title(), 'string')
if (guide.description !== undefined) {
  assert.equal(typeof guide.description, 'function', 'guide description must be a function')
  assert.equal(typeof guide.description(), 'string')
}
assert.equal(typeof type.definition.title, 'function', 'tab title must be a function')
assert.equal(slot.kind, 'slot')
assert.equal(slot.options.name, 'sidebar.right.pane.tab')
assert.equal(slot.options.key, 'dsh-dumate-gateway')
assert.equal(typeof slot.Component, 'function')

// Render the panel once with hooks stubbed: this catches typos in the tree even
// though effects (and therefore fetches) never run in this harness.
const tree = slot.Component({})
assert.equal(tree.type, 'div')

function walk(node, visit) {
  // Pure components in this panel take props and return nodes: expand them so
  // assertions see the real tree (svg, rect, input) rather than a component ref.
  // React carries children in props; this harness records them beside props.
  while (node !== null && typeof node === 'object' && !Array.isArray(node) && typeof node.type === 'function') {
    node = node.type({ ...(node.props ?? {}), children: node.children })
  }
  if (node === null || node === undefined || typeof node === 'boolean') return
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  if (typeof node !== 'object') return
  visit(node)
  for (const child of node.children) walk(child, visit)
}

const tags = []
const inputs = []
const svgs = []
walk(tree, node => {
  if (typeof node.type === 'string') tags.push(node.type)
  if (node.type === 'input') inputs.push(node.props)
  if (node.type === 'svg') svgs.push(node.props)
})

// The panel is a single column: strip, usage chart, latency, try card, actions,
// then two collapsed drawers. With no data yet the usage chart still renders
// seven empty bars, and both drawers stay closed, so exactly one input (the try
// box) is on screen.
assert.equal(svgs.length, 1, 'usage chart renders even without usage data')
assert.match(svgs[0]['aria-label'] ?? '', /seven days/i)
const rects = []
walk(tree, node => {
  if (node.type === 'rect') rects.push(node.props)
})
// One wash behind today plus seven baseline ticks while the ledger is empty.
assert.equal(rects.length, 8, 'usage chart draws today wash and one tick per day')
const ticks = rects.filter(rect => rect.height === 2)
assert.equal(ticks.length, 7, 'empty days draw a tick, not a bar')
const weekdayLabels = []
const proportion = []
walk(tree, node => {
  if (node.type === 'text' && node.props?.fontSize === 9) weekdayLabels.push(node.props)
  if (typeof node.props?.['aria-label'] === 'string' && /tokens in/i.test(node.props['aria-label'])) {
    proportion.push(node.props)
  }
})
assert.equal(weekdayLabels.length, 7, 'every day of the week gets a label')
assert.equal(proportion.length, 1, 'today split renders a proportion bar with an accessible label')
assert.equal(inputs.length, 1, 'only the try-it input is visible while drawers are closed')
assert.match(inputs[0].placeholder ?? '', /ask/i)
assert.ok(!tags.includes('ul'), 'the model list stays collapsed by default')

const selects = []
walk(tree, node => {
  if (node.type === 'select') selects.push(node)
})
assert.equal(selects.length, 1, 'the try card exposes a model picker')
assert.equal(selects[0].props.value, '', 'the picker starts on auto')
const options = selects[0].children.filter(child => child !== null && child?.type === 'option')
assert.equal(options.length, 1, 'with no catalog only the auto entry is offered')
assert.equal(options[0].props.value, '')
assert.equal(options[0].children[0], 'Auto (first model)')

const buttons = []
walk(tree, node => {
  if (node.type === 'button') buttons.push(node)
})
const probeButton = buttons.find(button => button.children?.[0] === 'Probe')
assert.ok(probeButton, 'the try card offers a one-click connection probe')
assert.equal(probeButton.props.type, 'button')

// The offline card: the one place the panel offers to start the two
// background processes. Rendered pure so each shape is checked directly.
const Panel = slot.Component
const offlineShape = (overrides) => {
  const nodes = []
  walk(Panel.HeadlessCard({
    headless: { enabled: true, running: false, signedIn: true, ...overrides },
    busy: false,
    error: null,
    onStart: () => nodes.push('start'),
    onStop: () => nodes.push('stop'),
  }), node => {
    if (node.type === 'button') nodes.push(node)
  })
  return nodes
}
const startNodes = offlineShape({})
const startButton = startNodes.find(node => node?.children?.[0] === 'Start headless')
assert.ok(startButton, 'an offline panel offers to start headless mode')
assert.equal(startButton.props.type, 'button')
startButton.props.onClick()
assert.ok(startNodes.includes('start'), 'the start button calls the route')

const stopNodes = offlineShape({ running: true })
const stopButton = stopNodes.find(node => node?.children?.[0] === 'Stop')
assert.ok(stopButton, 'a running headless backend can be stopped from the panel')
stopButton.props.onClick()
assert.ok(stopNodes.includes('stop'))

const signedOut = []
walk(Panel.HeadlessCard({
  headless: { enabled: true, running: false, signedIn: false },
  busy: false,
  error: null,
  onStart: () => {},
  onStop: () => {},
}), node => {
  if (typeof node.children?.[0] === 'string') signedOut.push(node.children[0])
})
assert.ok(signedOut.some(text => /sign in/i.test(text)), 'an unsigned account is told to sign in first')

// Both backends at once: the card warns and never tries to fix it itself.
const bothUp = []
walk(Panel.HeadlessCard({
  headless: { enabled: true, running: true, signedIn: true, desktopBaseURL: 'http://127.0.0.1:52274/api/qianfanproxy/v1' },
  busy: false,
  error: null,
  onStart: () => {},
  onStop: () => {},
}), node => {
  if (typeof node.children?.[0] === 'string') bothUp.push(node.children[0])
})
assert.ok(bothUp.some(text => /desktop app is also running/i.test(text)),
  'a second backend over the same data directory is called out')

const singleBackend = []
walk(Panel.HeadlessCard({
  headless: { enabled: true, running: true, signedIn: true, desktopBaseURL: null },
  busy: false,
  error: null,
  onStart: () => {},
  onStop: () => {},
}), node => {
  if (typeof node.children?.[0] === 'string') singleBackend.push(node.children[0])
})
assert.equal(singleBackend.some(text => /desktop app is also running/i.test(text)), false,
  'no warning when only the headless backend serves')

assert.equal(Panel.HeadlessCard({ headless: null, busy: false, error: null }), null,
  'with headless disabled the card stays off screen')

// The points card: today's spend is the headline number, not the lifetime
// balance. A null `today` (ledger unreachable) falls back to the balance so the
// card never blanks, and a null `quota` renders nothing.
function textsOf(node) {
  const out = []
  walk(node, n => {
    if (typeof n.children?.[0] === 'string') out.push(n.children[0])
  })
  return out
}

const todayTexts = textsOf(Panel.PointsCard({
  points: { ok: true, quota: { total: 33420, used: 3228.18, available: 30191.82 }, today: { used: 214.62, requests: 17 }, login: { hasIssued: true, totalTimes: 9, signInDays: ['2026-12-04'] } },
  busy: false,
  claim: null,
  onCheckIn: () => {},
}))
assert.ok(todayTexts.includes('214.62'), 'today\'s spend is the headline number')
// formatPoints groups thousands, so the meta line carries the separators.
assert.ok(todayTexts.some(text => text.includes('30,191.82')), 'the balance still shows in the meta line')
assert.ok(todayTexts.some(text => /17/.test(text)), 'the billed-request count shows')

const noToday = textsOf(Panel.PointsCard({
  points: { ok: true, quota: { total: 33420, used: 3228.18, available: 30191.82 }, today: null, login: { hasIssued: true, totalTimes: 9, signInDays: [] } },
  busy: false,
  claim: null,
  onCheckIn: () => {},
}))
assert.ok(noToday.includes('30,191.82'), 'without today the card falls back to the balance')
// The caller hides the card when `state.points === null`; if it does render
// without quota data it degrades to one sentence instead of blank numbers.
const unavailable = textsOf(Panel.PointsCard({ points: null, busy: false, claim: null, onCheckIn: () => {} }))
assert.ok(unavailable.includes('Points are unavailable right now.'), 'a quota-less card says so in words')

// Verify controls: one button offline (disabled), a reset once verdicts exist,
// a progress readout while busy, and the two summary sentences.
const verifyOffline = []
walk(Panel.VerifyControls({ verify: null, busy: false, error: null, online: false, onVerify: () => verifyOffline.push('v'), onClear: () => {} }),
  node => { if (node.type === 'button') verifyOffline.push(node) })
const verifyButton = verifyOffline.find(node => node?.type === 'button' && node.children?.[0] === 'Verify models')
assert.ok(verifyButton, 'the verify button is always offered')
assert.equal(verifyButton.props.disabled, true, 'verify is disabled while DuMate is offline')
assert.equal(verifyOffline.filter(node => node?.children?.[0] === 'Reset').length, 0, 'no reset before the first run')

const verifyBusy = textsOf(Panel.VerifyControls({ verify: { done: 4, total: 27 }, busy: true, error: null, online: true, onVerify: () => {}, onClear: () => {} }))
assert.ok(verifyBusy.some(text => text.includes('4') && text.includes('27')), 'a busy run reports its progress')

const verifyDone = []
walk(Panel.VerifyControls({ verify: { at: '2026-12-04T20:00:00.000Z', models: { a: { ok: true }, b: { ok: false }, c: { ok: false } } }, busy: false, error: null, online: true, onVerify: () => {}, onClear: () => verifyDone.push('clear') }),
  node => { if (node.type === 'button' || typeof node.children?.[0] === 'string') verifyDone.push(node) })
const resetButton = verifyDone.find(node => node?.children?.[0] === 'Reset')
assert.ok(resetButton, 'a stored run offers a reset')
resetButton.props.onClick()
assert.ok(verifyDone.includes('clear'), 'reset calls the clear route')
assert.ok(verifyDone.some(node => typeof node === 'object' && /2 unreachable/.test(node.children?.[0] ?? '')),
  'the summary names how many models are hidden')

const verifyInconclusive = textsOf(Panel.VerifyControls({ verify: { inconclusive: true, models: {} }, busy: false, error: null, online: true, onVerify: () => {}, onClear: () => {} }))
assert.ok(verifyInconclusive.some(text => /proved nothing/i.test(text)), 'an all-failed run is reported as inconclusive')

// The status route always folds in `{at: null, inconclusive: false, models: {}}`
// before any sweep has run. That empty shape must read as "never probed": no
// reset button, no "0 unreachable" summary — just the hint line.
const neverRan = []
walk(Panel.VerifyControls({ verify: { at: null, inconclusive: false, models: {} }, busy: false, error: null, online: true, onVerify: () => {}, onClear: () => neverRan.push('clear') }),
  node => { if (node.type === 'button' || typeof node.children?.[0] === 'string') neverRan.push(node) })
assert.equal(neverRan.filter(node => node?.children?.[0] === 'Reset').length, 0, 'no reset before a sweep has actually run')
assert.ok(!neverRan.some(node => /unreachable/.test(node.children?.[0] ?? '')), 'an empty verdicts object is not reported as a run')
assert.ok(neverRan.some(node => /Send one tiny request/i.test(node.children?.[0] ?? '')), 'the never-probed state shows the hint line')

// Verdict badges: one glyph per verdict, nothing before the first run.
assert.equal(Panel.VerdictBadge({ verdict: null, id: 'x' }), null, 'no badge before a run')
assert.equal(Panel.VerdictBadge({ verdict: { ok: true }, id: 'x' }).children[0], '✓')
assert.equal(Panel.VerdictBadge({ verdict: { ok: false, code: 'UNKNOWN_MODEL' }, id: 'x' }).children[0], '✗')

assert.equal(disposers.length, 3, 'both registrations and the dictionary must return a disposer')

// The panel follows the host language: with the host on English every key falls
// back to itself (the assertions above), with the host on Chinese the dictionary
// takes over. Editing one dictionary entry is enough to prove the switch.
assert.ok(panelDictionaries?.zh, 'the panel registers a Chinese dictionary')
assert.equal(Object.keys(panelDictionaries.zh).length > 80, true, 'the Chinese table covers the whole panel')
activeLocale = 'zh'
for (const listener of localeListeners) listener()
const chinese = []
walk(Panel({}), node => {
  if (typeof node.children?.[0] === 'string') chinese.push(node.children[0])
})
for (const expected of ['今日', '首字延迟', '试一下', '探测']) {
  assert.ok(chinese.includes(expected), 'the panel renders ' + expected + ' in Chinese')
}
assert.equal(chinese.some(text => text === 'Try it'), false, 'no English heading survives the switch')

console.log('client plugin: registrations and render ok')
