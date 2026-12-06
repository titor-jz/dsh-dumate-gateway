// Client half: a right-sidebar panel for the DuMate gateway.
//
// No build step: the browser module table supplies React. The panel first asks
// the host for a snapshot over the same-origin `/api` Fetch route, because the
// page's own policy may refuse a cross-origin call to 127.0.0.1:7321. Only when
// that route is missing does it fall back to the loopback HTTP gateway.
//
// Layout, top to bottom: status strip, usage chart, latency sparkline, try-it
// card, quick actions, then two collapsed drawers (models, diagnostics). Charts
// are hand-drawn inline SVG: the package is dependency-free and must follow the
// host theme, so no charting library and no hardcoded palette — everything is
// currentColor plus an accent.
window.__ModuleLoader__.load({
  id: 'dsh-dumate-gateway',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const TAB_ID = 'dsh-dumate-gateway'
    const KIND = 'dumateGateway'
    const GATEWAY = 'http://127.0.0.1:7321'
    const STATUS = '/api/dumate-gateway/status'
    const TRY = '/api/dumate-gateway/try'
    const HEADLESS = '/api/dumate-gateway/headless'
    const POINTS = '/api/dumate-gateway/points'
    const VERIFY = '/api/dumate-gateway/verify'
const CLOUD = '/api/dumate-gateway/cloud'
    const REFRESH_MS = 15000
    const NS = 'dumateGateway'
    const FAVORITES_KEY = 'dsh.dumate-gateway.favorites.v1'
    const LATENCY_KEY = 'dsh.dumate-gateway.latency.v1'
    const LATENCY_KEEP = 12
    const MODEL_KEY = 'dsh.dumate-gateway.model.v1'
    const ACCENT = '#4a7dff'
    const PANEL_NS = 'dumateGatewayPanel'

    // Keys are the English sentences with {placeholders}; a locale either has a
    // translation or falls back to the key, so an English host needs no entry at
    // all and no string can render as a missing-key marker.
    const TEXT_ZH = {
      'no samples yet': '还没有样本',
      'First-token latency, recent samples': '首字延迟（最近若干次）',
      'Headless DuMate': 'DuMate 无窗模式',
      'DuMate is not running': 'DuMate 没在运行',
      'Stop the two background processes this plugin started': '停止本插件启动的两个后台进程',
      'Stopping…': '停止中…',
      'Stop': '停止',
      'Start the two DuMate background processes without the desktop window': '不开桌面窗口，只起 DuMate 的两个后台进程',
      'Starting…': '启动中…',
      'Start headless': '启动无窗模式',
      'Two background processes are serving this gateway. The desktop window is not needed; memory stays around 60 MB instead of a gigabyte.': '两个后台进程正在为这个网关服务。不需要桌面窗口，内存约 60 MB，而不是一个 G。',
      'Start only the two DuMate binaries this gateway needs — about 59 MB instead of the full app. The window stays closed.': '只启动这个网关需要的两个 DuMate 进程，约 59 MB，不用开整包。窗口保持关闭。',
      'The DuMate desktop app is also running ({url}). Two backends share one data directory — close one of them to avoid trouble.': 'DuMate 桌面端也在运行（{url}）。两个后端共用同一个数据目录，建议关掉其中一个以免出问题。',
      'Sign in to the DuMate app once first: headless mode reads the account it stored.': '先在 DuMate 桌面端登录一次：无窗模式读的是它存下的账号。',
      'Cloud upstream': '云端上游',
      'Paste the DuMate console Cookie header once: open dumate.baidu.com in a browser, press F12, Network tab, copy the whole Cookie request header of any dumate-svc request.': '粘贴一次 DuMate 控制台 Cookie：浏览器打开 dumate.baidu.com，按 F12 进 Network，任选一个 dumate-svc 请求，复制整行 Cookie 请求头。',
      'Cookie stored ({fingerprint}, {names} values). Chats go straight to the DuMate cloud; nothing local needs to run.': 'Cookie 已保存（{fingerprint}，共 {names} 项）。对话直连 DuMate 云端，本机不需要跑任何服务。',
      'Saving…': '保存中…',
      'Save cookie': '保存 Cookie',
      'Replace cookie': '重新粘贴',
      'Paste a new cookie header, e.g. after the old session expired': '重新粘贴 Cookie（比如旧会话过期后）',
      'Forget cookie': '清除 Cookie',
      'Delete the stored cookie from this machine': '删除本机保存的 Cookie',
      'Points': '积分',
      '{count} check-ins': '已签到 {count} 次',
      'Points are unavailable right now.': '暂时拿不到积分数据。',
      'points': '积分',
      'points today': '今日积分',
      '{total} total · {used} used': '共 {total} · 已用 {used}',
      '{available} available · {total} total': '可用 {available} · 共 {total}',
      '{count} billed requests since midnight': '今日已计费 {count} 次请求',
      'Checked in today': '今天已签到',
      'Claim the daily check-in bonus': '领取今日签到奖励',
      'Checking in…': '签到中…',
      'Check in': '签到',
      'Checked in.': '已签到。',
      '{count} days logged': '已记录 {count} 天',
      'Details': '详细信息',
      'upstream': '上游',
      'gateway': '网关',
      'models': '模型',
      'headless': '无窗模式',
      'state file': '状态文件',
      'reason': '原因',
      'today': '今日',
      'off': '未启用',
      'running': '运行中',
      'stopped': '已停止',
      '{state} · ports {base}/{main}': '{state} · 端口 {base}/{main}',
      '{count} · mode {mode}': '{count} · 模式 {mode}',
      '{requests} req · {input} in / {output} out · {errors} err': '{requests} 次 · 输入 {input} / 输出 {output} · {errors} 错',
      'No host': '无宿主',
      'Online': '在线',
      'Offline': '离线',
      'Probing': '探测中',
      '{count} models': '{count} 个模型',
      'Refresh': '刷新',
      'Read the host again now': '立即重新读取',
      'Panel offline': '面板离线',
      'The panel asked ': '面板请求了 ',
      ' and then ': ' 和 ',
      '. Make sure DSH runs and the plugin is enabled.': '，都没有响应。请确认 DSH 正在运行、插件已启用。',
      'Today': '今日',
      '{requests} req · {errors} err': '{requests} 次 · {errors} 错',
      'tokens': 'tokens',
      'Today {input} uncached tokens in, {cache} from cache, {output} out': '今日输入 {input} 未缓存 token，命中缓存 {cache}，输出 {output}',
      'No requests yet today.': '今天还没有请求。',
      'cached {count}': '缓存 {count}',
      'in {count}': '输入 {count}',
      'out {count}': '输出 {count}',
      'last 7 days': '近 7 天',
      'First token': '首字延迟',
      'last': '最近',
      'samples': '样本',
      'Try it': '试一下',
      'Send a 16-token ping and report whether the upstream answers': '发一个 16 token 的 ping，看看上游是否响应',
      'Probing…': '探测中…',
      'Probe': '探测',
      'Ask something small…': '随便问一句…',
      'Test message': '测试消息',
      'Sending…': '发送中…',
      'Send': '发送',
      'Model': '模型',
      'Model used by the test message': '测试消息使用的模型',
      'Which model the test message goes to': '测试消息发给哪个模型',
      'Auto (first model)': '自动（第一个模型）',
      '{model} · first {first} · total {total}{usage}': '{model} · 首字 {first} · 总计 {total}{usage}',
      ' · {input} in / {output} out': ' · 输入 {input} / 输出 {output}',
      'Pinging the upstream…': '正在 ping 上游…',
      '✓ Connected · {model} · first {first} · total {total}': '✓ 已连接 · {model} · 首字 {first} · 总计 {total}',
      'Probe sends a 16-token ping; Send spends a real completion. Nothing leaves this panel until you click.': '探测只发 16 token；发送会真的消耗一次补全。不点按钮，不会发出任何请求。',
      'Copy base URL': '复制地址',
      'Copy curl': '复制 curl',
      'No upstream yet': '还没有上游',
      'base URL': '地址',
      'curl example': 'curl 示例',
      'copied {what}': '已复制{what}',
      'Models ({count})': '模型（{count}）',
      'read {time}': '读取于 {time}',
      'Filter by id, name or modality': '按 id、名称或模态过滤',
      'Filter models': '过滤模型',
      'DuMate is not running. Start it with the button at the top, or open the desktop app; this panel follows within 15 seconds.': 'DuMate 没在运行。用上面的按钮启动，或打开桌面端；这个面板会在 15 秒内跟上。',
      'The upstream is online but reports no models.': '上游在线，但没有报告任何模型。',
      'No model matches “{query}”.': '没有匹配“{query}”的模型。',
      'text + image': '文本 + 图片',
      'text': '文本',
      'Remove from favorites': '取消收藏',
      'Add to favorites': '加入收藏',
      'Unstar {id}': '取消收藏 {id}',
      'Star {id}': '收藏 {id}',
      'Model availability': '模型可用性',
      'Verify models': '探测可用性',
      'Verifying {done}/{total}…': '探测中 {done}/{total}…',
      'Reset': '清除结果',
      'Send one tiny request to every model, then hide the ones that fail': '给每个模型发一次极小请求，失败的自动隐藏',
      'Start DuMate first': '请先启动 DuMate',
      'Forget the stored verdicts and show every model again': '清除已存结果，重新显示全部模型',
      'Every probe failed, so this run proved nothing and hid nothing. Check that DuMate is running.': '这次探测全部失败，说明结果不可信，没有隐藏任何模型。请确认 DuMate 正在运行。',
      'Verified {time} — {bad} unreachable, hidden from the picker.': '探测于 {time} —— {bad} 个不可用，已从选择器隐藏。',
      'reachable': '可用',
      'unreachable — {message}': '不可用 —— {message}',
      '{id} reachable': '{id} 可用',
      '{id} unreachable': '{id} 不可用',
      '{id}\ncontext {window} · {modality}\nclick to copy the id': '{id}\n上下文 {window} · {modality}\n点击复制 id',
      '{id}\ncontext {window} · {modality} · verified {time} in {ms}\nclick to copy the id': '{id}\n上下文 {window} · {modality} · {time} 探测通过（{ms}）\n点击复制 id',
      '{id}\n{message}\nhidden from the picker until the next run passes': '{id}\n{message}\n下次探测通过前已从选择器隐藏',
      '{date} · {prompt} in ({cached} cached) + {output} out · {requests} requests': '{date} · 输入 {prompt}（缓存 {cached}）+ 输出 {output} · {requests} 次请求',
      'Tokens per day over the last seven days; today {tokens}': '近 7 天每日 token 数；今天 {tokens}',
      'Sun': '周日', 'Mon': '周一', 'Tue': '周二', 'Wed': '周三', 'Thu': '周四', 'Fri': '周五', 'Sat': '周六',
      '(empty reply)': '（空回复）',
      '(thinking only — the token budget ran out before any answer)': '（只有思考内容——token 预算在给出答案前用完了）',
      'DuMate gateway': 'DuMate 网关',
      'Upstream status and the models it offers': '上游状态与可用模型',
    }

    // Bound by apply(); until then every key resolves to itself, which keeps the
    // offline registration test reading English literals.
    let boundTranslate = null

    function t(key, params) {
      let out = typeof boundTranslate === 'function' ? boundTranslate(key, params) : key
      if (params !== undefined && typeof out === 'string' && out.indexOf('{') !== -1) {
        out = out.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
      }
      return out
    }

    const styles = {
      root: {
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        padding: '12px 14px 22px',
        font: 'inherit',
        color: 'inherit',
        overflowY: 'auto',
        height: '100%',
        boxSizing: 'border-box',
      },
      strip: { display: 'flex', alignItems: 'center', gap: '8px', minHeight: '22px' },
      cookieBox: {
        width: '100%',
        boxSizing: 'border-box',
        font: '11px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace',
        color: 'inherit',
        background: 'rgba(127,127,127,0.08)',
        border: '1px solid rgba(127,127,127,0.28)',
        borderRadius: '8px',
        padding: '6px 8px',
        resize: 'vertical',
      },
      dot: { width: '7px', height: '7px', borderRadius: '50%', flex: '0 0 auto' },
      statusText: { fontSize: '12px', fontWeight: 600, letterSpacing: '0.01em', margin: 0 },
      spacer: { flex: '1 1 auto' },
      ghost: {
        font: 'inherit',
        fontSize: '11px',
        padding: '2px 7px',
        borderRadius: '6px',
        border: '1px solid rgba(127,127,127,0.28)',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        opacity: 0.85,
        whiteSpace: 'nowrap',
      },
      card: {
        border: '1px solid rgba(127,127,127,0.18)',
        borderRadius: '10px',
        padding: '10px 12px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        background: 'rgba(127,127,127,0.03)',
      },
      cardHead: { display: 'flex', alignItems: 'center', gap: '8px' },
      label: {
        margin: 0,
        fontSize: '10.5px',
        fontWeight: 600,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        opacity: 0.55,
      },
      big: { margin: 0, fontSize: '22px', fontWeight: 650, lineHeight: 1.15, letterSpacing: '-0.01em' },
      bigUnit: { fontSize: '11.5px', fontWeight: 500, opacity: 0.55, marginLeft: '4px' },
      meta: { font: 'inherit', fontSize: '11px', opacity: 0.68, margin: 0, lineHeight: 1.5 },
      propTrack: {
        display: 'flex',
        gap: '2px',
        height: '6px',
        borderRadius: '999px',
        background: 'rgba(127,127,127,0.13)',
        overflow: 'hidden',
        margin: '2px 0 0',
      },
      propIn: { background: ACCENT, opacity: 0.42, borderRadius: '999px' },
      propCache: { background: ACCENT, opacity: 0.16, borderRadius: '999px' },
      propOut: { background: ACCENT, borderRadius: '999px' },
      legendRow: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      legend: { display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '10.5px', opacity: 0.72 },
      dotIn: { width: '6px', height: '6px', borderRadius: '50%', background: ACCENT, opacity: 0.42, display: 'inline-block' },
      dotCache: { width: '6px', height: '6px', borderRadius: '50%', background: ACCENT, opacity: 0.16, display: 'inline-block' },
      dotOut: { width: '6px', height: '6px', borderRadius: '50%', background: ACCENT, display: 'inline-block' },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace' },
      row: { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' },
      statBlock: { display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '64px' },
      statValue: { fontSize: '15px', fontWeight: 600, letterSpacing: '-0.01em' },
      statLabel: { fontSize: '10px', opacity: 0.55, letterSpacing: '0.04em', textTransform: 'uppercase' },
      search: {
        font: 'inherit',
        fontSize: '12px',
        padding: '5px 8px',
        borderRadius: '6px',
        border: '1px solid rgba(127,127,127,0.28)',
        background: 'transparent',
        color: 'inherit',
        width: '100%',
        boxSizing: 'border-box',
      },
      list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '4px' },
      modelPick: { display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 },
      select: {
        font: 'inherit',
        fontSize: '11px',
        color: 'inherit',
        background: 'transparent',
        border: '1px solid rgba(127,127,127,0.28)',
        borderRadius: '6px',
        padding: '2px 4px',
        maxWidth: '100%',
      },
      modelRow: {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: '5px 7px',
        borderRadius: '6px',
        border: '1px solid transparent',
        font: 'inherit',
        fontSize: '11.5px',
        color: 'inherit',
        background: 'transparent',
        cursor: 'pointer',
        textAlign: 'left',
        width: '100%',
        boxSizing: 'border-box',
      },
      star: {
        font: 'inherit',
        fontSize: '12px',
        lineHeight: 1,
        padding: 0,
        border: 0,
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        opacity: 0.7,
        flex: '0 0 auto',
      },
      modelName: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      dim: { opacity: 0.55, fontSize: '10.5px', whiteSpace: 'nowrap' },
      empty: { font: 'inherit', fontSize: '11.5px', opacity: 0.7, lineHeight: 1.6, margin: 0 },
      warn: {
        font: 'inherit',
        fontSize: '11.5px',
        lineHeight: 1.6,
        margin: 0,
        color: '#d97706',
      },
      detailsRow: {
        display: 'grid',
        gridTemplateColumns: '72px 1fr',
        columnGap: '8px',
        rowGap: '3px',
        fontSize: '11px',
        margin: 0,
      },
      detailsKey: { opacity: 0.55, whiteSpace: 'nowrap' },
      detailsValue: { overflowWrap: 'anywhere' },
      actions: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
      input: {
        font: 'inherit',
        fontSize: '12px',
        padding: '6px 8px',
        borderRadius: '7px',
        border: '1px solid rgba(127,127,127,0.28)',
        background: 'transparent',
        color: 'inherit',
        width: '100%',
        boxSizing: 'border-box',
      },
      send: {
        font: 'inherit',
        fontSize: '11.5px',
        fontWeight: 600,
        padding: '6px 12px',
        borderRadius: '7px',
        border: `1px solid ${ACCENT}`,
        background: ACCENT,
        color: '#fff',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      sendDisabled: { opacity: 0.55, cursor: 'default' },
      answer: {
        margin: 0,
        fontSize: '12px',
        lineHeight: 1.55,
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        maxHeight: '152px',
        overflowY: 'auto',
      },
      divider: { height: '1px', background: 'rgba(127,127,127,0.16)', border: 0, margin: 0 },
      drawerHead: {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        padding: 0,
        border: 0,
        background: 'transparent',
        color: 'inherit',
        font: 'inherit',
        cursor: 'pointer',
        width: '100%',
        textAlign: 'left',
      },
      caret: { fontSize: '10px', opacity: 0.6, width: '10px' },
      chip: {
        fontSize: '10.5px',
        padding: '1px 6px',
        borderRadius: '999px',
        border: '1px solid rgba(127,127,127,0.25)',
        opacity: 0.8,
        whiteSpace: 'nowrap',
      },
      verifiedOk: {
        fontSize: '10.5px',
        lineHeight: 1,
        color: '#2f9e44',
        opacity: 0.95,
        whiteSpace: 'nowrap',
      },
      verifiedBad: {
        fontSize: '10.5px',
        lineHeight: 1,
        color: '#d64545',
        opacity: 0.95,
        whiteSpace: 'nowrap',
      },
    }

    // ---------------------------------------------------------------- helpers

    function formatWindow(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return ''
      if (value >= 1000000) return `${Math.round(value / 100000) / 10}M`
      if (value >= 1000) return `${Math.round(value / 1000)}K`
      return String(value)
    }

    function formatMs(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`
    }

    function formatTokens(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
      if (value >= 1000000) return `${(value / 1000000).toFixed(1)}M`
      if (value >= 1000) return `${(value / 1000).toFixed(1)}K`
      return String(value)
    }

    // Points are money-shaped: thousands separators, no K/M rounding.
    function formatPoints(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
      return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
    }

    // A reasoning model can spend the whole budget thinking, which would read as
    // an empty bubble. Fall back to the thinking text and label it.
    function shownAnswer(result) {
      if (typeof result?.text === 'string' && result.text !== '') return result.text
      if (typeof result?.reasoning === 'string' && result.reasoning !== '') {
        return `${result.reasoning}\n\n${t('(thinking only — the token budget ran out before any answer)')}`
      }
      return t('(empty reply)')
    }

    function localDayKey(date) {
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      return `${date.getFullYear()}-${month}-${day}`
    }

    function weekday(date) {
      return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()]
    }

    // Seven buckets ending today, so the chart has a fixed shape even when the
    // ledger is empty (empty days draw as a two-pixel stub).
    function lastSevenDays(usage) {
      const byDate = new Map()
      if (usage !== null && Array.isArray(usage.days)) {
        for (const day of usage.days) {
          if (typeof day?.date === 'string') byDate.set(day.date, day)
        }
      }
      const series = []
      const now = new Date()
      for (let offset = 6; offset >= 0; offset -= 1) {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
        const key = localDayKey(date)
        const day = byDate.get(key)
        const input = typeof day?.input_tokens === 'number' ? day.input_tokens : 0
        const output = typeof day?.output_tokens === 'number' ? day.output_tokens : 0
        const cacheRead = typeof day?.cache_read_tokens === 'number' ? day.cache_read_tokens : 0
        const cacheWrite = typeof day?.cache_write_tokens === 'number' ? day.cache_write_tokens : 0
        series.push({
          date: key,
          label: weekday(date),
          requests: typeof day?.requests === 'number' ? day.requests : 0,
          inputTokens: input,
          outputTokens: output,
          cacheReadTokens: cacheRead,
          cacheWriteTokens: cacheWrite,
          // Same total the host's own statistics print: cached input is real
          // context that was sent, it is merely cheaper. Keeping it out made
          // this panel disagree with Settings by a factor of thirty.
          tokens: input + cacheRead + cacheWrite + output,
          errors: typeof day?.errors === 'number' ? day.errors : 0,
          isToday: offset === 0,
        })
      }
      return series
    }

    function readList(key) {
      try {
        const raw = window.localStorage.getItem(key)
        const parsed = raw === null ? [] : JSON.parse(raw)
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    }

    function writeList(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value))
      } catch {
        // Blocked storage costs a favorite or a spark point, never the panel.
      }
    }

    function readString(key) {
      try {
        const raw = window.localStorage.getItem(key)
        return typeof raw === 'string' && raw !== '' ? raw : null
      } catch {
        return null
      }
    }

    function writeString(key, value) {
      try {
        window.localStorage.setItem(key, value)
      } catch {
        // Losing the remembered model just means the next attempt starts on auto.
      }
    }

    function readFavorites() {
      return readList(FAVORITES_KEY).filter(id => typeof id === 'string')
    }

    function readLatency() {
      return readList(LATENCY_KEY)
        .filter(point => point !== null && typeof point === 'object' && typeof point.ms === 'number')
        .slice(-LATENCY_KEEP)
    }

    function percentile(values, ratio) {
      if (values.length === 0) return null
      const sorted = [...values].sort((left, right) => left - right)
      const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * ratio)))
      return sorted[index]
    }

    // ------------------------------------------------------------------ atoms

    function Dot({ online }) {
      const color = online === true ? '#2e9e5b' : online === false ? '#c9483f' : 'rgba(127,127,127,0.55)'
      return h('span', { style: { ...styles.dot, background: color }, 'aria-hidden': true })
    }

    function Card({ children }) {
      return h('section', { style: styles.card }, children)
    }

    function Stat({ label, value }) {
      return h('div', { style: styles.statBlock },
        h('span', { style: styles.statValue }, value),
        h('span', { style: styles.statLabel }, label))
    }

    // ---------------------------------------------------------------- charts

    // Seven days of paired in/out bars: thin columns read as activity at a
    // glance, and today gets a soft band plus its own value label. Empty days
    // stay as a two-pixel tick so the baseline still reads as a time axis.
    // Seven slim days. Bars beat a line here: days are discrete events, and the
    // empty days have to read as "nothing happened", not as a dip in a curve.
    function UsageChart({ series }) {
      const width = 320
      const height = 88
      const top = 12
      const baseline = 64
      const plot = baseline - top
      const max = Math.max(0, ...series.map(day => day.tokens))
      const slot = width / series.length
      const barWidth = 6
      const gap = 3
      const groupWidth = barWidth * 2 + gap
      const today = series[series.length - 1]
      // Prompt total, matching the host's statistics: cache hits are context
      // that was sent, just billed at a lower rate.
      const promptOf = day => day.inputTokens + day.cacheReadTokens + day.cacheWriteTokens
      const heightsOf = day => ({
        input: max > 0 && promptOf(day) > 0 ? Math.max(2, Math.round((promptOf(day) / max) * plot)) : 0,
        output: max > 0 && day.outputTokens > 0 ? Math.max(2, Math.round((day.outputTokens / max) * plot)) : 0,
      })

      const bars = []
      series.forEach((day, index) => {
        const groupX = index * slot + (slot - groupWidth) / 2
        if (day.tokens === 0) {
          bars.push(h('rect', {
            key: day.date,
            x: groupX,
            y: baseline - 1.5,
            width: groupWidth,
            height: 2,
            rx: 1,
            fill: 'currentColor',
            opacity: 0.16,
          }))
          return
        }
        const { input, output } = heightsOf(day)
        bars.push(h('g', { key: day.date },
          input > 0 ? h('rect', {
            x: groupX,
            y: baseline - input,
            width: barWidth,
            height: input,
            rx: 2.5,
            fill: 'url(#dumate-gateway-in)',
            opacity: day.isToday ? 1 : 0.85,
          }) : null,
          output > 0 ? h('rect', {
            x: groupX + barWidth + gap,
            y: baseline - output,
            width: barWidth,
            height: output,
            rx: 2.5,
            fill: 'url(#dumate-gateway-out)',
            opacity: day.isToday ? 1 : 0.6,
          }) : null,
          h('title', null, t('{date} · {prompt} in ({cached} cached) + {output} out · {requests} requests', {
            date: day.date,
            prompt: promptOf(day),
            cached: day.cacheReadTokens,
            output: day.outputTokens,
            requests: day.requests,
          }))))
      })

      const todayHeights = heightsOf(today)
      const todayTop = baseline - Math.max(todayHeights.input, todayHeights.output)
      const todayX = (series.length - 1) * slot + (slot - groupWidth) / 2

      return h('svg', {
        viewBox: `0 0 ${width} ${height}`,
        preserveAspectRatio: 'xMidYMid meet',
        role: 'img',
        'aria-label': t('Tokens per day over the last seven days; today {tokens}', { tokens: today.tokens }),
        style: { width: '100%', height: '88px', display: 'block', overflow: 'visible' },
      },
      h('defs', null,
        h('linearGradient', { id: 'dumate-gateway-in', x1: '0', y1: '0', x2: '0', y2: '1' },
          h('stop', { offset: '0%', stopColor: ACCENT, stopOpacity: 0.55 }),
          h('stop', { offset: '100%', stopColor: ACCENT, stopOpacity: 0.28 })),
        h('linearGradient', { id: 'dumate-gateway-out', x1: '0', y1: '0', x2: '0', y2: '1' },
          h('stop', { offset: '0%', stopColor: ACCENT, stopOpacity: 1 }),
          h('stop', { offset: '100%', stopColor: ACCENT, stopOpacity: 0.7 }))),
      max === 0 ? null : h('line', {
        x1: 0,
        y1: top + 0.5,
        x2: width,
        y2: top + 0.5,
        stroke: 'currentColor',
        strokeWidth: 0.5,
        strokeDasharray: '2 4',
        opacity: 0.18,
      }),
      max === 0 ? null : h('text', {
        x: 0,
        y: top - 2,
        textAnchor: 'start',
        fontSize: 8,
        fill: 'currentColor',
        opacity: 0.38,
        style: { fontVariantNumeric: 'tabular-nums' },
      }, formatTokens(max)),
      // The band frames today's bars and the value label above them, so the
      // highlight looks intentional instead of a box around empty space.
      h('rect', {
        x: todayX - 6,
        y: (today.tokens === 0 ? top : todayTop) - 20,
        width: groupWidth + 12,
        height: (today.tokens === 0 ? plot : baseline - todayTop) + 24,
        rx: 9,
        fill: ACCENT,
        opacity: 0.055,
      }),
      h('line', {
        x1: 0,
        y1: baseline + 0.5,
        x2: width,
        y2: baseline + 0.5,
        stroke: 'currentColor',
        strokeWidth: 0.5,
        opacity: 0.2,
      }),
      bars,
      today.tokens === 0 ? null : h('text', {
        x: todayX + groupWidth / 2,
        y: todayTop - 8,
        textAnchor: 'middle',
        fontSize: 9.5,
        fontWeight: 650,
        fill: ACCENT,
        style: { fontVariantNumeric: 'tabular-nums' },
      }, formatTokens(today.tokens)),
      series.map((day, index) => h('text', {
        key: `${day.date}-label`,
        x: index * slot + slot / 2,
        y: 82,
        textAnchor: 'middle',
        fontSize: 9,
        fontWeight: day.isToday ? 650 : 400,
        fill: 'currentColor',
        opacity: day.isToday ? 0.95 : 0.4,
      }, t(day.label))))
    }

    function LatencySpark({ points }) {
      const width = 120
      const height = 28
      if (points.length === 0) {
        return h('span', { style: styles.dim }, t('no samples yet'))
      }
      const values = points.map(point => point.ms)
      const max = Math.max(1, ...values)
      const step = points.length === 1 ? 0 : width / (points.length - 1)
      const coords = values.map((value, index) => {
        const x = points.length === 1 ? width / 2 : index * step
        const y = height - 3 - (value / max) * (height - 8)
        return [Math.round(x * 10) / 10, Math.round(y * 10) / 10]
      })
      const last = coords[coords.length - 1]
      return h('svg', {
        viewBox: `0 0 ${width} ${height}`,
        preserveAspectRatio: 'none',
        role: 'img',
        'aria-label': t('First-token latency, recent samples'),
        style: { width: '120px', height: '28px', display: 'block', overflow: 'visible' },
      },
      h('polyline', {
        points: coords.map(pair => pair.join(',')).join(' '),
        fill: 'none',
        stroke: ACCENT,
        strokeWidth: 1.6,
        strokeLinejoin: 'round',
        strokeLinecap: 'round',
        opacity: 0.85,
      }),
      h('circle', { cx: last[0], cy: last[1], r: 2.1, fill: ACCENT }))
    }

    /**
     * The offline card that offers to start the two background processes.
     *
     * Pure, so the registration test can render each of its three shapes without
     * a live gateway: not running, starting, and unable to sign in.
     */
    // Cloud mode: no desktop app anywhere -- one pasted console cookie mints the
    // gateway token. This card is the only credential UI: paste, see the stored
    // fingerprint (never the cookie itself), refresh the paste, or forget it.
    function CloudCard({ cloud, paste, busy, error, onPaste, onSave, onForget }) {
      if (cloud === null || cloud === undefined) return null
      const stored = cloud.cookie ?? null
      const token = cloud.token ?? null
      const editing = stored === null || paste.open === true
      return h(Card, null,
        h('div', { style: styles.cardHead },
          h('p', { style: styles.label }, t('Cloud upstream')),
          h('span', { style: styles.spacer }),
          h(Dot, { online: stored !== null ? (token !== null || undefined) : false })),
        stored === null
          ? h('p', { style: styles.meta },
            t('Paste the DuMate console Cookie header once: open dumate.baidu.com in a browser, press F12, Network tab, copy the whole Cookie request header of any dumate-svc request.'))
          : h('p', { style: styles.meta },
            t('Cookie stored ({fingerprint}, {names} values). Chats go straight to the DuMate cloud; nothing local needs to run.', {
              fingerprint: stored.fingerprint,
              names: stored.names ?? '—',
            })),
        editing
          ? h('textarea', {
            style: styles.cookieBox,
            rows: 3,
            value: paste.text,
            placeholder: 'bce-sessionid=…; BDUSS=…; STOKEN=…',
            spellCheck: false,
            onChange: event => onPaste(event.target.value),
          })
          : null,
        error === null || error === undefined ? null : h('p', { style: styles.warn }, error),
        h('div', { style: styles.actions },
          editing
            ? h('button', {
              type: 'button',
              style: { ...styles.ghost, borderColor: ACCENT, color: ACCENT, opacity: busy ? 0.55 : 1 },
              disabled: busy,
              onClick: onSave,
            }, busy ? t('Saving…') : t('Save cookie'))
            : h('button', {
              type: 'button',
              style: styles.ghost,
              disabled: busy,
              title: t('Paste a new cookie header, e.g. after the old session expired'),
              onClick: () => onPaste(null),
            }, t('Replace cookie')),
          stored !== null && !editing
            ? h('button', {
              type: 'button',
              style: { ...styles.ghost, borderColor: '#c9483f', color: '#c9483f' },
              disabled: busy,
              title: t('Delete the stored cookie from this machine'),
              onClick: onForget,
            }, t('Forget cookie'))
            : null))
    }

    function HeadlessCard({ headless, busy, error, onStart, onStop }) {
      if (headless === null || headless === undefined) return null
      return h(Card, null,
        h('div', { style: styles.cardHead },
          h('p', { style: styles.label }, headless.running ? t('Headless DuMate') : t('DuMate is not running')),
          h('span', { style: styles.spacer }),
          headless.running
            ? h('button', {
              type: 'button',
              style: styles.ghost,
              disabled: busy,
              title: t('Stop the two background processes this plugin started'),
              onClick: onStop,
            }, busy ? t('Stopping…') : t('Stop'))
            : h('button', {
              type: 'button',
              style: {
                ...styles.ghost,
                borderColor: ACCENT,
                color: ACCENT,
                opacity: busy ? 0.55 : 1,
              },
              disabled: busy,
              title: t('Start the two DuMate background processes without the desktop window'),
              onClick: onStart,
            }, busy ? t('Starting…') : t('Start headless'))),
        headless.running
          ? h('p', { style: styles.meta },
            t('Two background processes are serving this gateway. The desktop window is not needed; memory stays around 60 MB instead of a gigabyte.'))
          : h('p', { style: styles.meta },
            t('Start only the two DuMate binaries this gateway needs — about 59 MB instead of the full app. The window stays closed.')),
        // Both backends up at once is the one state worth flagging: the desktop
        // app and these two processes write the same data directory, and nobody
        // has verified what DuMate does when that happens. Warn, never act.
        headless.running === true && typeof headless.desktopBaseURL === 'string'
          ? h('p', { style: styles.warn },
            t('The DuMate desktop app is also running ({url}). Two backends share one data directory — close one of them to avoid trouble.', { url: headless.desktopBaseURL }))
          : null,
        headless.signedIn === false
          ? h('p', { style: styles.empty }, t('Sign in to the DuMate app once first: headless mode reads the account it stored.'))
          : null,
        error === null || error === undefined ? null : h('p', { style: styles.empty }, error))
    }

    // Points: the daily check-in the desktop app's own UI offers. Balance and
    // state come from the host route; the button is the only thing that claims,
    // and it is hidden once the day is claimed.
    function PointsCard({ points, busy, claim, onCheckIn }) {
      const quota = points?.quota ?? null
      const login = points?.login ?? null
      const today = points?.today ?? null
      const issued = login?.hasIssued === true
      const claimMessage = claim?.phase === 'running' || claim?.phase === 'done' || claim?.phase === 'error'
        ? claim.message
        : null
      const message = claimMessage ?? points?.message ?? null

      // The headline is what today cost; the balance moves to the meta line.
      // `today` is best-effort — when the ledger read failed, fall back to the
      // previous "available" headline rather than showing a wrong zero.
      const headline = today !== null ? today.used : quota?.available ?? null

      return h(Card, null,
        h('div', { style: styles.cardHead },
          h('p', { style: styles.label }, t('Points')),
          h('span', { style: styles.spacer }),
          login === null ? null : h('span', { style: styles.dim }, t('{count} check-ins', { count: login.totalTimes }))),
        quota === null
          ? h('p', { style: styles.empty }, t('Points are unavailable right now.'))
          : h('p', { style: styles.big },
            formatPoints(headline),
            h('span', { style: styles.bigUnit }, today !== null ? t('points today') : t('points'))),
        quota === null
          ? null
          : h('p', { style: styles.meta },
            today !== null
              ? t('{available} available · {total} total', { available: formatPoints(quota.available), total: formatPoints(quota.total) })
              : t('{total} total · {used} used', { total: formatPoints(quota.total), used: formatPoints(quota.used) })),
        today !== null && today.requests > 0
          ? h('p', { style: styles.meta }, t('{count} billed requests since midnight', { count: today.requests }))
          : null,
        h('div', { style: styles.actions },
          issued
            ? h('span', { style: styles.chip }, t('Checked in today'))
            : h('button', {
              type: 'button',
              style: busy
                ? { ...styles.ghost, opacity: 0.55 }
                : { ...styles.ghost, borderColor: ACCENT, color: ACCENT, opacity: 1 },
              disabled: busy,
              title: t('Claim the daily check-in bonus'),
              onClick: onCheckIn,
            }, busy ? t('Checking in…') : t('Check in')),
          h('span', { style: styles.spacer }),
          login === null
            ? null
            : h('span', { style: styles.dim }, t('{count} days logged', { count: Array.isArray(login.signInDays) ? login.signInDays.length : 0 }))),
        message === null || message === ''
          ? null
          : h('p', { style: claim?.phase === 'error' ? styles.warn : styles.meta }, message))
    }

    // A standalone card, always visible (it used to live inside the collapsed
    // models drawer, where nobody could find it). One press starts a background
    // sweep over the listed catalog; the route answers 202 at once and GET
    // reports progress, so the panel polls instead of holding a request open.
    // Nothing here is on a timer: every probe spends real quota, so it only runs
    // when a person presses the button.
    function VerifyControls({ verify, busy, error, online, onVerify, onClear }) {
      const byId = verify?.models ?? null
      const done = verify?.done ?? 0
      const total = verify?.total ?? 0
      const at = verify?.at ?? null
      const inconclusive = verify?.inconclusive === true
      // `at` is only stamped when a sweep finished; an empty `models` object
      // with no timestamp means "never probed", not "probed, all fine".
      const ran = at !== null && byId !== null
      const bad = byId === null ? 0 : Object.values(byId).filter(row => row?.ok === false).length

      return h(Card, null,
        h('div', { style: styles.cardHead },
          h('p', { style: styles.label }, t('Model availability')),
          h('span', { style: styles.spacer }),
          h('button', {
            type: 'button',
            style: busy || online !== true
              ? { ...styles.ghost, opacity: 0.55 }
              : { ...styles.ghost, borderColor: ACCENT, color: ACCENT, opacity: 1 },
            disabled: busy || online !== true,
            title: online === true
              ? t('Send one tiny request to every model, then hide the ones that fail')
              : t('Start DuMate first'),
            onClick: onVerify,
          }, busy
            ? t('Verifying {done}/{total}…', { done, total })
            : t('Verify models')),
          ran === false || busy
            ? null
            : h('button', {
              type: 'button',
              style: styles.ghost,
              title: t('Forget the stored verdicts and show every model again'),
              onClick: onClear,
            }, t('Reset'))),
        error === null || error === undefined || error === ''
          ? null
          : h('p', { style: styles.empty }, error),
        inconclusive === true
          ? h('p', { style: styles.empty }, t('Every probe failed, so this run proved nothing and hid nothing. Check that DuMate is running.'))
          : ran === true && !busy
            ? h('p', { style: styles.meta }, t('Verified {time} — {bad} unreachable, hidden from the picker.', {
              time: new Date(at).toLocaleString(),
              bad,
            }))
            : busy || error
              ? null
              : h('p', { style: styles.dim }, t('Send one tiny request to every model, then hide the ones that fail')))
    }

    /** One row's last verdict: a small mark, or nothing before the first run. */
    function VerdictBadge({ verdict, id }) {
      if (verdict === null || verdict === undefined) return null
      const ok = verdict.ok === true
      return h('span', {
        style: ok ? styles.verifiedOk : styles.verifiedBad,
        title: ok ? t('reachable') : t('unreachable — {message}', { message: verdict.message || verdict.code || '' }),
        'aria-label': ok ? t('{id} reachable', { id }) : t('{id} unreachable', { id }),
      }, ok ? '✓' : '✗')
    }

    // ------------------------------------------------------------------ panel

    function Panel() {
      // Re-render on a host language switch: t() itself reads the active locale
      // on every call, this only makes React ask again.
      const [, tickLocale] = React.useState(0)
      React.useEffect(() => {
        const unsubscribe = Panel.subscribeLocale?.(() => tickLocale(value => value + 1))
        return typeof unsubscribe === 'function' ? unsubscribe : undefined
      }, [])
      const [state, setState] = React.useState({
        phase: 'loading',
        health: null,
        models: [],
        error: null,
        copied: null,
        query: '',
        favorites: [],
        readAt: null,
        prompt: '',
        model: '',
        attempt: null,
        probe: null,
        headless: null,
        headlessBusy: false,
        headlessError: null,
        points: null,
        pointsBusy: false,
        pointsClaim: null,
        verify: null,
        verifyBusy: false,
        verifyError: null,
        latency: [],
        showModels: false,
        showDetails: false,
        cloud: null,
        cloudBusy: false,
        cloudError: null,
        cloudPaste: { open: false, text: '' },
      })
      const alive = React.useRef(true)

      const load = React.useCallback(async () => {
        // Same-origin first: this route only answers the owner peer, so a page
        // served from any origin (including a remote GUI) can always read it.
        let health = null
        let models = []
        try {
          const response = await fetch(STATUS, { headers: { accept: 'application/json' } })
          if (response.ok) {
            health = await response.json()
            models = Array.isArray(health?.models) ? health.models : []
          }
        } catch {
          // Older host without the route: fall through to the HTTP gateway.
        }
        if (health === null) {
          try {
            const healthResponse = await fetch(`${GATEWAY}/health`)
            if (!healthResponse.ok) throw new Error(`health ${healthResponse.status}`)
            health = await healthResponse.json()
            if (health?.upstream?.online === true) {
              const modelsResponse = await fetch(`${GATEWAY}/v1/models`)
              if (modelsResponse.ok) {
                const payload = await modelsResponse.json()
                models = Array.isArray(payload?.data) ? payload.data : []
              }
            }
          } catch (error) {
            if (alive.current) {
              setState(prev => ({
                ...prev,
                phase: 'error',
                health: prev.health,
                models: prev.models,
                error: error instanceof Error ? error.message : String(error),
              }))
            }
            return
          }
        }
        if (alive.current) {
          // The status payload carries the stored verdicts, so the drawer can
          // mark rows before the verify route is ever called.
          const verified = health?.verified ?? null
          setState(prev => ({
            ...prev,
            phase: 'ready',
            health,
            models,
            headless: health?.headless ?? null,
            verify: verified === null
              ? prev.verify
              : { ...(prev.verify ?? {}), at: verified.at ?? null, inconclusive: verified.inconclusive === true, models: verified.verdicts ?? {} },
            error: null,
            readAt: new Date(),
          }))
        }

        // The points card is optional: an older host or `points.enabled: false`
        // leaves it absent instead of showing an empty box.
        let pointsPayload = null
        try {
          const pointsResponse = await fetch(POINTS, { headers: { accept: 'application/json' } })
          if (pointsResponse.ok) pointsPayload = await pointsResponse.json()
        } catch {
          // Keep whatever the last read produced.
        }
        if (pointsPayload !== null && alive.current) {
          setState(prev => ({ ...prev, points: pointsPayload }))
        }

        // Cloud card: only exists in cloud mode; the status payload says so.
        if (health?.cloud?.enabled === true) {
          try {
            const cloudResponse = await fetch(CLOUD, { headers: { accept: 'application/json' } })
            if (cloudResponse.ok && alive.current) {
              const payload = await cloudResponse.json()
              setState(prev => ({
                ...prev,
                cloud: payload,
                // A stored cookie closes the paste box again on every poll;
                // while none is stored the box stays open.
                cloudPaste: payload?.cookie === null || payload?.cookie === undefined
                  ? { open: true, text: prev.cloudPaste.text }
                  : { open: prev.cloudPaste.open, text: prev.cloudPaste.text },
              }))
            }
          } catch {
            // Keep whatever the last read produced.
          }
        }

        // Verification state is best-effort too: an older host without the
        // route leaves the drawer showing plain model rows.
        let verifyPayload = null
        try {
          const verifyResponse = await fetch(VERIFY, { headers: { accept: 'application/json' } })
          if (verifyResponse.ok) verifyPayload = await verifyResponse.json()
        } catch {
          // Keep whatever the last read produced.
        }
        if (verifyPayload !== null && alive.current) {
          setState(prev => ({ ...prev, verify: verifyPayload, verifyBusy: verifyPayload.running === true }))
        }
      }, [])

      React.useEffect(() => {
        alive.current = true
        setState(prev => ({
          ...prev,
          favorites: readFavorites(),
          latency: readLatency(),
          model: readString(MODEL_KEY) ?? '',
        }))
        load()
        const timer = setInterval(load, REFRESH_MS)
        return () => {
          alive.current = false
          clearInterval(timer)
        }
      }, [load])

      const copy = React.useCallback(async (value, what) => {
        try {
          await navigator.clipboard.writeText(value)
          if (alive.current) setState(prev => ({ ...prev, copied: what }))
        } catch {
          // Clipboard permission is the page's business; a failure changes nothing here.
        }
      }, [])

      const star = React.useCallback(id => {
        setState(prev => {
          const favorites = prev.favorites.includes(id)
            ? prev.favorites.filter(item => item !== id)
            : [id, ...prev.favorites]
          writeList(FAVORITES_KEY, favorites)
          return { ...prev, favorites }
        })
      }, [])

      const send = React.useCallback(async () => {
        const prompt = state.prompt.trim()
        if (prompt === '' || state.attempt?.phase === 'running') return
        setState(prev => ({ ...prev, attempt: { phase: 'running' } }))
        try {
          const response = await fetch(TRY, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify(state.model === '' ? { prompt } : { prompt, model: state.model }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload?.ok !== true) {
            throw new Error(payload?.message ?? `try route returned ${response.status}`)
          }
          if (alive.current) {
            setState(prev => {
              const latency = typeof payload.first_token_ms === 'number'
                ? [...prev.latency, {
                  at: Date.now(),
                  ms: payload.first_token_ms,
                  model: payload.model,
                }].slice(-LATENCY_KEEP)
                : prev.latency
              writeList(LATENCY_KEY, latency)
              return { ...prev, attempt: { phase: 'done', result: payload }, latency }
            })
          }
        } catch (error) {
          if (alive.current) {
            setState(prev => ({
              ...prev,
              attempt: { phase: 'error', error: error instanceof Error ? error.message : String(error) },
            }))
          }
        }
        // The usage counters behind the status route just moved.
        load()
      }, [state.prompt, state.model, state.attempt, load])

      // One click, sixteen tokens: enough to prove the upstream answers, cheap
      // enough that a nervous user can press it as often as they like.
      const probeNow = React.useCallback(async () => {
        if (state.probe?.phase === 'running') return
        // The status route already knows whether DuMate is up: say so instead of
        // spending a round trip to collect a raw transport error.
        if (state.health?.upstream?.online === false) {
          setState(prev => ({
            ...prev,
            probe: { phase: 'error', error: 'DuMate is not running. Start the desktop app, then probe again.' },
          }))
          return
        }
        setState(prev => ({ ...prev, probe: { phase: 'running' } }))
        try {
          const body = state.model === ''
            ? { prompt: 'ping', max_tokens: 16 }
            : { prompt: 'ping', max_tokens: 16, model: state.model }
          const response = await fetch(TRY, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify(body),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload?.ok !== true) {
            throw new Error(payload?.message ?? `try route returned ${response.status}`)
          }
          if (alive.current) {
            // A probe measures the same first-token moment a real message does, so
            // it feeds the sparkline too — that way the card has samples before the
            // first real Send, without inventing traffic.
            setState(prev => {
              const latency = typeof payload.first_token_ms === 'number'
                ? [...prev.latency, {
                  at: Date.now(),
                  ms: payload.first_token_ms,
                  model: payload.model,
                }].slice(-LATENCY_KEEP)
                : prev.latency
              writeList(LATENCY_KEY, latency)
              return { ...prev, probe: { phase: 'done', result: payload }, latency }
            })
          }
        } catch (error) {
          if (alive.current) {
            setState(prev => ({
              ...prev,
              probe: { phase: 'error', error: error instanceof Error ? error.message : String(error) },
            }))
          }
        }
        load()
        // state.health is read by the offline guard above: keep it in the deps,
        // otherwise the callback keeps the first render's (null) health forever.
      }, [state.model, state.probe, state.health, load])

      /**
       * Headless mode: the two DuMate binaries without the Electron window.
       *
       * The panel only ever asks for an action — the host decides what starting
       * means. When `headless.autoStart` is on, the plugin has usually started it
       * already and this button just reports the state.
       */
      const checkInNow = React.useCallback(async () => {
        if (state.pointsBusy) return
        setState(prev => ({ ...prev, pointsBusy: true, pointsClaim: { phase: 'running', message: null } }))
        try {
          const response = await fetch(POINTS, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ action: 'checkin' }),
          })
          const payload = await response.json().catch(() => null)
          if (alive.current) {
            setState(prev => ({
              ...prev,
              pointsBusy: false,
              pointsClaim: {
                phase: payload?.ok === true ? 'done' : 'error',
                message: payload?.message ?? (response.ok ? t('Checked in.') : `points route returned ${response.status}`),
              },
            }))
          }
        } catch (error) {
          if (alive.current) {
            setState(prev => ({
              ...prev,
              pointsBusy: false,
              pointsClaim: {
                phase: 'error',
                message: error instanceof Error ? error.message : String(error),
              },
            }))
          }
        }
        load()
      }, [state.pointsBusy, load])

      const cloudPaste = React.useCallback(text => {
        setState(prev => ({
          ...prev,
          cloudPaste: text === null ? { open: true, text: '' } : { open: true, text },
          cloudError: null,
        }))
      }, [])

      const cloudSave = React.useCallback(async () => {
        setState(prev => ({ ...prev, cloudBusy: true, cloudError: null }))
        try {
          const response = await fetch(CLOUD, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ cookie: state.cloudPaste.text }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload?.ok !== true) {
            throw new Error(typeof payload?.message === 'string' ? payload.message : `HTTP ${response.status}`)
          }
          if (alive.current) {
            setState(prev => ({
              ...prev,
              cloudBusy: false,
              cloudPaste: { open: false, text: '' },
              cloud: { ...(prev.cloud ?? {}), cookie: payload.cookie },
            }))
          }
          load()
        } catch (error) {
          if (alive.current) {
            setState(prev => ({ ...prev, cloudBusy: false, cloudError: error instanceof Error ? error.message : String(error) }))
          }
        }
      }, [state.cloudPaste.text, load])

      const cloudForget = React.useCallback(async () => {
        setState(prev => ({ ...prev, cloudBusy: true, cloudError: null }))
        try {
          const response = await fetch(CLOUD, { method: 'DELETE' })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          if (alive.current) {
            setState(prev => ({
              ...prev,
              cloudBusy: false,
              cloud: { ...(prev.cloud ?? {}), cookie: null, token: null },
              cloudPaste: { open: true, text: '' },
            }))
          }
        } catch (error) {
          if (alive.current) {
            setState(prev => ({ ...prev, cloudBusy: false, cloudError: error instanceof Error ? error.message : String(error) }))
          }
        }
      }, [])

      const callHeadless = React.useCallback(async action => {
        if (state.headlessBusy) return
        setState(prev => ({ ...prev, headlessBusy: true, headlessError: null }))
        try {
          const response = await fetch(HEADLESS, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ action }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload?.ok !== true) {
            throw new Error(payload?.message ?? `headless route returned ${response.status}`)
          }
          if (alive.current) {
            setState(prev => ({ ...prev, headless: payload.headless ?? prev.headless }))
          }
        } catch (error) {
          if (alive.current) {
            setState(prev => ({
              ...prev,
              headlessError: error instanceof Error ? error.message : String(error),
            }))
          }
        }
        if (alive.current) setState(prev => ({ ...prev, headlessBusy: false }))
        load()
      }, [state.headlessBusy, load])

      // One press verifies the whole catalog: the route starts the sweep in the
      // background and answers 202, so this polls the same route for progress
      // instead of holding a request open for tens of seconds.
      const verifyModels = React.useCallback(async () => {
        if (state.verifyBusy) return
        setState(prev => ({ ...prev, verifyBusy: true, verifyError: null }))
        try {
          const response = await fetch(VERIFY, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ action: 'start' }),
          })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload?.ok !== true) {
            throw new Error(payload?.message ?? `verify route returned ${response.status}`)
          }
        } catch (error) {
          if (alive.current) {
            setState(prev => ({
              ...prev,
              verifyBusy: false,
              verifyError: error instanceof Error ? error.message : String(error),
            }))
            return
          }
        }
        load()
      }, [state.verifyBusy, load])

      const clearVerify = React.useCallback(async () => {
        if (state.verifyBusy) return
        setState(prev => ({ ...prev, verifyError: null }))
        try {
          await fetch(VERIFY, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ action: 'clear' }),
          })
        } catch {
          // A failed clear only means the old verdicts are still on screen.
        }
        load()
      }, [state.verifyBusy, load])

      const query = state.query.trim().toLowerCase()
      const matches = query.length === 0
        ? state.models
        : state.models.filter(model => {
          const haystack = [
            model.id,
            model.name,
            ...(Array.isArray(model.input_modalities) ? model.input_modalities : []),
          ].filter(part => typeof part === 'string').join(' ').toLowerCase()
          return haystack.includes(query)
        })
      const starred = matches.filter(model => state.favorites.includes(model.id))
      const ordered = [...starred, ...matches.filter(model => !state.favorites.includes(model.id))]
      // Verification verdicts, keyed by model id. `verify.models` only exists
      // once a run has stored something, so an untouched install shows no
      // badges at all instead of a column of question marks. VerifyControls
      // computes its own summary from `state.verify`; this is only the per-row
      // lookup the model list needs.
      const verifyById = state.verify?.models ?? null

      const health = state.health
      const online = health?.upstream?.online ?? null
      const headlessState = state.headless
      const gatewayUp = health?.gateway?.version !== undefined
      const total = health?.upstream?.models ?? state.models.length
      const reason = typeof health?.reason === 'string' ? health.reason : null
      const baseURL = typeof health?.upstream?.baseURL === 'string' ? health.upstream.baseURL : null
      const configPath = typeof health?.upstream?.config_path === 'string' ? health.upstream.config_path : null
      const modelsMode = health?.gateway?.models_mode ?? null
      const usage = health?.usage ?? null
      const series = lastSevenDays(usage)
      const today = series[series.length - 1]
      const latency = state.latency
      const lastLatency = latency.length === 0 ? null : latency[latency.length - 1].ms
      const median = percentile(latency.map(point => point.ms), 0.5)
      const statusLabel = state.phase === 'error' ? t('No host') : online === true ? t('Online') : online === false ? t('Offline') : t('Probing')

      const refresh = h('button', {
        type: 'button',
        style: styles.ghost,
        onClick: load,
        title: t('Read the host again now'),
      }, t('Refresh'))

      return h('div', { style: styles.root },

        // ---------------------------------------------------------- status strip
        h('div', { style: styles.strip },
          h(Dot, { online }),
          h('p', { style: styles.statusText }, statusLabel),
          online === true ? h('span', { style: styles.chip }, t('{count} models', { count: total })) : null,
          headlessState?.running === true ? h('span', { style: styles.chip }, t('headless')) : null,
          h('span', { style: styles.spacer }),
          h('span', { style: styles.dim }, gatewayUp ? `v${health.gateway.version}` : ''),
          refresh),

        state.phase === 'error'
          ? h(Card, null,
            h('p', { style: styles.label }, t('Panel offline')),
            h('p', { style: styles.empty },
              t('The panel asked '),
              h('code', { style: styles.mono }, STATUS),
              t(' and then '),
              h('code', { style: styles.mono }, GATEWAY),
              t('. Make sure DSH runs and the plugin is enabled.')),
            h('p', { style: { ...styles.empty, ...styles.mono } }, state.error ?? ''),
            h('div', { style: styles.actions }, refresh))
          : null,

        // --------------------------------------------------------- cloud cookie
        // Cloud mode only: the pasted-cookie card. Shown whenever the host says
        // cloud is enabled -- including when online is unknown, because the very
        // first thing a phone install needs is the paste box.
        state.cloud !== null
          ? h(CloudCard, {
            cloud: {
              cookie: state.cloud?.cookie ?? null,
              token: state.cloud?.token ?? null,
              names: state.cloud?.cookie?.names,
            },
            paste: state.cloudPaste,
            busy: state.cloudBusy,
            error: state.cloudError,
            onPaste: cloudPaste,
            onSave: cloudSave,
            onForget: cloudForget,
          })
          : null,

        // ------------------------------------------------------ headless prompt
        // Shown when the gateway is offline (offer to start) and also while a
        // headless backend is serving (offer to stop it), never merely because
        // the desktop app is running.
        (online === false || headlessState?.running === true) && headlessState !== null
          ? h(HeadlessCard, {
            headless: headlessState,
            busy: state.headlessBusy,
            error: state.headlessError,
            onStart: () => callHeadless('start'),
            onStop: () => callHeadless('stop'),
          })
          : null,

        // ------------------------------------------------------------ usage card
        h(Card, null,
          h('div', { style: styles.cardHead },
            h('p', { style: styles.label }, t('Today')),
            h('span', { style: styles.spacer }),
            h('span', { style: styles.dim }, t('{requests} req · {errors} err', { requests: today.requests, errors: today.errors }))),
          h('p', { style: styles.big },
            formatTokens(today.tokens),
            h('span', { style: styles.bigUnit }, t('tokens'))),
          h('div', {
            style: styles.propTrack,
            role: 'img',
            'aria-label': t('Today {input} uncached tokens in, {cache} from cache, {output} out', {
              input: today.inputTokens,
              cache: today.cacheReadTokens,
              output: today.outputTokens,
            }),
          },
          today.cacheReadTokens > 0 ? h('span', { style: { ...styles.propCache, flex: String(today.cacheReadTokens) } }) : null,
          today.inputTokens > 0 ? h('span', { style: { ...styles.propIn, flex: String(today.inputTokens) } }) : null,
          today.outputTokens > 0 ? h('span', { style: { ...styles.propOut, flex: String(today.outputTokens) } }) : null),
          today.tokens === 0
            ? h('p', { style: styles.meta }, t('No requests yet today.'))
            : h('div', { style: styles.legendRow },
              h('span', { style: styles.legend },
                h('span', { style: styles.dotCache }), t('cached {count}', { count: formatTokens(today.cacheReadTokens) })),
              h('span', { style: styles.legend },
                h('span', { style: styles.dotIn }), t('in {count}', { count: formatTokens(today.inputTokens) })),
              h('span', { style: styles.legend },
                h('span', { style: styles.dotOut }), t('out {count}', { count: formatTokens(today.outputTokens) })),
              h('span', { style: styles.spacer }),
              h('span', { style: styles.dim }, t('last 7 days'))),
          h(UsageChart, { series })),

        // ----------------------------------------------------------- points card
        state.points === null
          ? null
          : h(PointsCard, {
            points: state.points,
            busy: state.pointsBusy,
            claim: state.pointsClaim,
            onCheckIn: checkInNow,
          }),

        // ---------------------------------------------------------- latency card
        h(Card, null,
          h('div', { style: styles.cardHead },
            h('p', { style: styles.label }, t('First token')),
            h('span', { style: styles.spacer }),
            h(LatencySpark, { points: latency })),
          h('div', { style: styles.row },
            h(Stat, { label: t('last'), value: formatMs(lastLatency) }),
            h(Stat, { label: 'p50', value: formatMs(median) }),
            h(Stat, { label: t('samples'), value: String(latency.length) }))),

        // -------------------------------------------------------------- try card
        h(Card, null,
          h('div', { style: styles.cardHead },
            h('p', { style: styles.label }, t('Try it')),
            h('span', { style: styles.spacer }),
            h('button', {
              type: 'button',
              style: state.probe?.phase === 'running'
                ? { ...styles.ghost, opacity: 0.55 }
                : { ...styles.ghost, borderColor: ACCENT, color: ACCENT, opacity: 1 },
              disabled: state.probe?.phase === 'running',
              title: t('Send a 16-token ping and report whether the upstream answers'),
              onClick: probeNow,
            }, state.probe?.phase === 'running' ? t('Probing…') : t('Probe'))),
          h('div', { style: styles.actions },
            h('input', {
              type: 'text',
              style: { ...styles.input, flex: '1 1 140px' },
              placeholder: t('Ask something small…'),
              value: state.prompt,
              'aria-label': t('Test message'),
              onChange: event => setState(prev => ({ ...prev, prompt: event.target.value })),
              onKeyDown: event => {
                if (event.key === 'Enter') send()
              },
            }),
            h('button', {
              type: 'button',
              style: state.attempt?.phase === 'running'
                ? { ...styles.send, ...styles.sendDisabled }
                : styles.send,
              disabled: state.attempt?.phase === 'running',
              onClick: send,
            }, state.attempt?.phase === 'running' ? t('Sending…') : t('Send'))),
          h('div', { style: styles.modelPick },
            h('span', { style: styles.dim }, t('Model')),
            h('select', {
              style: styles.select,
              value: state.model,
              'aria-label': t('Model used by the test message'),
              title: t('Which model the test message goes to'),
              onChange: event => {
                const model = event.target.value
                writeString(MODEL_KEY, model)
                setState(prev => ({ ...prev, model }))
              },
            },
            h('option', { value: '' }, t('Auto (first model)')),
            state.models.map(model => h('option', { key: model.id, value: model.id },
              model.name && model.name !== model.id ? `${model.name} — ${model.id}` : model.id)))),
          state.attempt?.phase === 'done'
            ? h('p', { style: styles.answer }, shownAnswer(state.attempt.result))
            : null,
          state.attempt?.phase === 'done'
            ? h('p', { style: { ...styles.dim, ...styles.mono } },
              t('{model} · first {first} · total {total}{usage}', {
                model: state.attempt.result.model ?? '',
                first: formatMs(state.attempt.result.first_token_ms),
                total: formatMs(state.attempt.result.total_ms),
                usage: state.attempt.result.usage
                  ? t(' · {input} in / {output} out', {
                    input: formatTokens(state.attempt.result.usage.inputTokens),
                    output: formatTokens(state.attempt.result.usage.outputTokens),
                  })
                  : '',
              }))
            : null,
          state.attempt?.phase === 'error'
            ? h('p', { style: styles.empty }, state.attempt.error)
            : null,
          state.probe === null
            ? null
            : state.probe.phase === 'running'
              ? h('p', { style: styles.dim }, t('Pinging the upstream…'))
              : state.probe.phase === 'error'
                ? h('p', { style: { ...styles.empty, margin: 0 } }, '\u2717 ', state.probe.error)
                : h('p', { style: { ...styles.dim, margin: 0 } },
                  t('✓ Connected · {model} · first {first} · total {total}', {
                    model: state.probe.result.model ?? 'auto',
                    first: formatMs(state.probe.result.first_token_ms),
                    total: formatMs(state.probe.result.total_ms),
                  })),
          h('p', { style: styles.dim }, t('Probe sends a 16-token ping; Send spends a real completion. Nothing leaves this panel until you click.'))),

        // -------------------------------------------- model availability (verify)
        // Always visible: this used to live inside the collapsed models drawer,
        // where a person could not find the button.
        h(VerifyControls, {
          verify: state.verify,
          busy: state.verifyBusy,
          error: state.verifyError,
          online,
          onVerify: verifyModels,
          onClear: clearVerify,
        }),

        // ------------------------------------------------------- quick actions
        h('div', { style: styles.actions },
          h('button', {
            type: 'button',
            style: styles.ghost,
            title: baseURL ?? t('No upstream yet'),
            onClick: () => copy(baseURL ?? '', t('base URL')),
          }, t('Copy base URL')),
          h('button', {
            type: 'button',
            style: styles.ghost,
            onClick: () => copy(
              `curl -N ${GATEWAY}/v1/chat/completions \\\n  -H 'content-type: application/json' \\\n  -d '{"model":"<id>","messages":[{"role":"user","content":"hi"}],"stream":true}'`,
              t('curl example')),
          }, t('Copy curl')),
          state.copied === null ? null : h('span', { style: styles.dim }, t('copied {what}', { what: state.copied }))),

        // ------------------------------------------------------- models drawer
        h('div', { style: { ...styles.card, gap: '6px' } },
          h('button', {
            type: 'button',
            style: styles.drawerHead,
            'aria-expanded': state.showModels,
            onClick: () => setState(prev => ({ ...prev, showModels: !prev.showModels })),
          },
          h('span', { style: styles.caret }, state.showModels ? '▾' : '▸'),
          h('p', { style: styles.label }, t('Models ({count})', { count: state.models.length })),
          h('span', { style: styles.spacer }),
          online === true ? h('span', { style: styles.dim }, t('read {time}', { time: state.readAt === null ? '—' : state.readAt.toLocaleTimeString() })) : null),

          state.showModels
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
              h('input', {
                type: 'search',
                style: styles.search,
                placeholder: t('Filter by id, name or modality'),
                value: state.query,
                'aria-label': t('Filter models'),
                onChange: event => setState(prev => ({ ...prev, query: event.target.value })),
              }),
              state.models.length === 0
                ? h('p', { style: styles.empty }, online === false
                  ? t('DuMate is not running. Start it with the button at the top, or open the desktop app; this panel follows within 15 seconds.')
                  : t('The upstream is online but reports no models.'))
                : null,
              ordered.length === 0 && state.models.length > 0
                ? h('p', { style: styles.empty }, t('No model matches “{query}”.', { query: state.query }))
                : null,
              h('ul', { style: styles.list }, ordered.map(model => {
                const modality = Array.isArray(model.input_modalities) && model.input_modalities.includes('image')
                  ? t('text + image')
                  : t('text')
                const isStarred = state.favorites.includes(model.id)
                const verdict = verifyById === null ? null : verifyById[model.id] ?? null
                return h('li', { key: model.id, style: { display: 'flex', alignItems: 'center', gap: '3px' } },
                  h('button', {
                    type: 'button',
                    style: styles.star,
                    title: isStarred ? t('Remove from favorites') : t('Add to favorites'),
                    'aria-label': isStarred ? t('Unstar {id}', { id: model.id }) : t('Star {id}', { id: model.id }),
                    onClick: () => star(model.id),
                  }, isStarred ? '★' : '☆'),
                  h('button', {
                    type: 'button',
                    style: styles.modelRow,
                    title: verdict === null
                      ? t('{id}\ncontext {window} · {modality}\nclick to copy the id', {
                        id: model.id,
                        window: formatWindow(model.context_window),
                        modality,
                      })
                      : verdict.ok === true
                        ? t('{id}\ncontext {window} · {modality} · verified {time} in {ms}\nclick to copy the id', {
                          id: model.id,
                          window: formatWindow(model.context_window),
                          modality,
                          time: typeof verdict.at === 'string' ? new Date(verdict.at).toLocaleString() : '—',
                          ms: formatMs(verdict.ms),
                        })
                        : t('{id}\n{message}\nhidden from the picker until the next run passes', {
                          id: model.id,
                          message: verdict.message || verdict.code || 'unreachable',
                        }),
                    onClick: () => copy(model.id, model.id),
                  },
                  h('span', { style: styles.modelName }, model.id),
                  h('span', { style: styles.dim }, `${formatWindow(model.context_window)} · ${modality}`)),
                  h(VerdictBadge, { verdict, id: model.id }))
              })))
            : null),

        // ---------------------------------------------------- diagnostics drawer
        h('div', { style: { ...styles.card, gap: '6px' } },
          h('button', {
            type: 'button',
            style: styles.drawerHead,
            'aria-expanded': state.showDetails,
            onClick: () => setState(prev => ({ ...prev, showDetails: !prev.showDetails })),
          },
          h('span', { style: styles.caret }, state.showDetails ? '▾' : '▸'),
          h('p', { style: styles.label }, t('Details'))),

          state.showDetails
            ? h('div', { style: styles.detailsRow },
              h('span', { style: styles.detailsKey }, t('upstream')),
              h('span', { ...styles.detailsValue, style: { ...styles.detailsValue, ...styles.mono } }, baseURL ?? '—'),
              h('span', { style: styles.detailsKey }, t('gateway')),
              h('span', { style: { ...styles.detailsValue, ...styles.mono } }, `${GATEWAY} · v${health?.gateway?.version ?? '?'}`),
              h('span', { style: styles.detailsKey }, t('models')),
              h('span', { style: styles.detailsValue }, t('{count} · mode {mode}', { count: total, mode: modelsMode ?? '?' })),
              h('span', { style: styles.detailsKey }, t('headless')),
              h('span', { style: styles.detailsValue },
                headlessState === null
                  ? t('off')
                  : t('{state} · ports {base}/{main}', {
                    state: headlessState.running ? t('running') : t('stopped'),
                    base: headlessState.baseProxyPort,
                    main: headlessState.mainServerPort,
                  })),
              h('span', { style: styles.detailsKey }, t('state file')),
              h('span', { style: { ...styles.detailsValue, ...styles.mono }, title: configPath ?? '' }, configPath ?? '—'),
              reason === null ? null : h('span', { style: styles.detailsKey }, t('reason')),
              reason === null ? null : h('span', { style: styles.detailsValue }, reason),
              h('span', { style: styles.detailsKey }, t('today')),
              h('span', { style: styles.detailsValue },
                usage === null
                  ? '—'
                  : t('{requests} req · {input} in / {output} out · {errors} err', {
                    requests: usage.requests,
                    input: formatTokens(usage.input_tokens),
                    output: formatTokens(usage.output_tokens),
                    errors: usage.errors,
                  })))
            : null))
    }

    return {
      // Service keys, not package ids: package.json's dsh.client.inject lists the
      // client packages this module needs loaded first.
      inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        if (ctx.locale !== undefined && typeof ctx.locale.register === 'function') {
          ctx.effect(() => {
            boundTranslate = ctx.locale.bind(PANEL_NS)
            const dispose = ctx.locale.register(PANEL_NS, { zh: TEXT_ZH })
            return () => {
              boundTranslate = null
              dispose()
            }
          }, 'dumate-gateway: panel dictionaries')
          Panel.subscribeLocale = callback => ctx.locale.subscribe(callback)
        }

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: KIND,
          priority: 'extension',
          keepMounted: true,
          title: () => 'DuMate',
          guide: [{
            id: 'status',
            order: 60,
            // The guide renders `entry.title()` and `entry.description?.()`: both
            // must be functions, not strings, or the whole guide body throws.
            title: () => t('DuMate gateway'),
            description: () => t('Upstream status and the models it offers'),
          }],
        }), 'dumate-gateway: sidebar tab type')

        // The registration test renders the offline card in each of its shapes;
        // exposing it keeps that test honest without a live gateway.
        Panel.HeadlessCard = HeadlessCard
        Panel.PointsCard = PointsCard
        Panel.VerifyControls = VerifyControls
        Panel.VerdictBadge = VerdictBadge

        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          locale: NS,
        }, Panel)), 'dumate-gateway: sidebar panel')
      },
    }
  },
})
