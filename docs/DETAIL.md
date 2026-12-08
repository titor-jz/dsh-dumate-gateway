# DuMate gateway

Adds local OpenAI-compatible model services to DeepSeek Harness, starting with the DuMate desktop app.

## What it does

Once installed, the bundle registers a `gateway` provider route on the harness LLM service. The
route advertises the models it can serve, so they appear in the model selector, and streams replies
through the standard harness chunk protocol.

## Current state

- Registers a `gateway` provider route whose catalog is the live DuMate model table, curated to chat
  models by default (43 raw rows collapse to 17 on the author's install), so those models appear in
  the model selector with their real context windows.
- Forwards chat completions to the DuMate proxy with true streaming: reasoning and text arrive as
  separate blocks, usage is reported before the finish chunk.
- Exposes a thinking level (Off / On) for the models that support it, mapped onto DuMate's single
  `thinking: {type: 'disabled' | 'enabled'}` switch rather than onto `reasoning_effort`, which the
  proxy accepts and ignores (see "Thinking control" below).
- Reads the proxy address from the file DuMate writes on every launch, so a moving port needs no
  configuration.
- Declares the harness adapter contract in full: the class is structural rather than extending
  `LlmAdapter`, so it carries the base hooks the harness calls without a guard (`providerInfo`,
  `providerRetryPolicy`, `imageRequestPricing`, `imageRequestTarget`, `listModels`, `resolveModel`).
  `test/adapter-shape.mjs` pins that surface; a missing hook used to crash context compaction with
  `imageRequestPricing is not a function`.
- Speaks the harness language: the panel registers its strings with the client locale service under
  the `dumateGatewayPanel` namespace, keyed by the English sentence, and ships a Chinese table. An
  unknown locale falls back to the key itself, so English needs no table; switching the language in
  the host re-renders the panel through `ctx.locale.subscribe`.
- When DuMate is not running at all, the catalog falls back to a single placeholder model that
  explains how to start the app instead of failing silently.
- A loopback HTTP gateway on `127.0.0.1:7321` exposes the same upstream as OpenAI
  (`/v1/models`, `/v1/chat/completions` with SSE) and minimal Anthropic (`/v1/messages`), so curl,
  scripts and Claude Code can use it without DSH.
- A right-sidebar panel shows the upstream status and the model list, with click-to-copy model ids
  and a ready-to-paste curl example; it refreshes every 15 seconds and explains what to do when
  DuMate is offline.
- Optional headless mode: starts DuMate's two background binaries (`dumate-base-proxy` and
  `dumate-main-server`) without the Electron window. Two processes and about 59 MB instead of
  fourteen and about 1 GB, with identical streaming. It reuses the account already stored in
  `auth.json`, generates the per-launch nonce the backend expects, and does nothing while the
  desktop app is running.

## Headless mode

The desktop app is a shell around two binaries. Starting those two directly is enough for this
gateway — verified on DuMate 1.0.92 with the app fully closed: non-streaming and streaming
completions both answer, two processes, ~59 MB resident.

Four details decide whether it works, and `src/upstream/headless.js` handles all of them:

1. the backend refuses to start without a login context (`loginMode is required`), which is rebuilt
   from `auth.json`;
2. `DUMATE_INAPP_KEY` is a per-launch shared nonce, not a secret, so a fresh one is generated — and
   one nonce per start, used by both processes, because the base proxy takes it as an HTTP proxy
   password while the backend sends it as `X-Dumate-Inapp-Key`;
3. the backend resolves its data directory relative to the process working directory, which must be
   `%APPDATA%\qianfan-desktop-app`;
4. **the backend must be given the shell's proxy environment.** The Electron shell does not only
   pass `DUMATE_*`; it also sets `HTTP(S)_PROXY` to
   `http://proxy:<nonce>@127.0.0.1:<base proxy port>`, so the backend reaches the gateway *through
   the base proxy*, which resolves the hostname itself. Started without that, the backend uses the
   machine's own resolver, and an intermittent one shows up as a failed run in the harness —
   `failed to forward request to upstream` in the UI, `dial tcp: lookup dumate-svc.baidu.com: no
   such host` in `Main.log`, repeated for every retry. This was a real, reported outage on
   2026-11-18 21:06 and 21:16; the same minute buckets in the log hold 15 and 8 resolver failures,
   while the headless gateway logged **924 `status=200` and zero upstream failures** in that window,
   which is why the failure looked like the harness's own forwarding and not the backend's DNS.

   The login and nonce alone are not enough, and the symptom is misleading: everything looks
   healthy (`/health` reports `online: true`, models list fine) until a request needs the upstream
   and the resolver happens to fail.

The plugin never starts anything by itself: `headless.enabled` adds the capability, `autoStart`
(default `false`) is the only way to opt into load-time starts, and `stopOnUnload` defaults to
false so a DSH restart does not kill the backend you are using.

Two safety rules keep it from doing damage:

- `stop()` kills a pid only after `Get-Process -Id <pid>` reports an image name containing
  `dumate-main-server` or `dumate-base-proxy`. Windows recycles pids, and killing an unrelated
  process tree is worse than leaving one behind; a pid that is already gone counts as a match so
  the `taskkill` fails harmlessly.
- **the pid worth killing is the listener, not the launcher.** Both binaries start through a
  one-line `cmd /c` wrapper (the wrapper is what carries the per-launch environment), and that
  wrapper exits as soon as it has handed off, so the pid `Win32_Process.Create` returns is already
  dead a moment later. `stop()` therefore also resolves whoever is listening on the two configured
  ports through `netstat -ano`, still gated on the image name, and the state file records the
  listening pid when one is visible. Fixed in 0.0.6, after a real run reported `stop` succeeded
  while both processes were still up — 2 processes and ~59 MB that the panel said were gone.
- the desktop app and these two processes share one data directory, and nobody has verified what
  DuMate does when both are up. `status()` therefore reports `desktopBaseURL` when the app's own
  endpoint answers (probed at the URL the app wrote to its state file, not at the headless
  override), and the panel shows a warning. It never stops one of them on its own.

`readCatalog()` returns both `baseURL` (what requests go to, which headless may override) and
`fileBaseURL` (what the app last wrote); only the latter can tell whether the app itself is
serving.

## Cloud mode

`upstream: 'cloud'` serves installs that have no desktop app anywhere — a phone running DSH Go,
or a machine DuMate does not ship for. Everything above assumes a local proxy; cloud mode talks to
the same server-side gateway the desktop app talks to, directly over HTTPS.

The upstream is the public DuMate service pair:

- `https://console.bce.baidu.com/api/dumate/app/token/get` (GET, cookie header) mints a
  short-lived gateway token (~14 h per `result.expired_at`);
- `https://dumate-svc.baidu.com/gateway/apis/v1/chat/completions` takes that token as
  `Authorization: Bearer` and speaks plain OpenAI streaming.

The credential is one pasted console cookie header, stored owner-only (`0600`, best effort on
Windows) at `<DSH_HOME>/dumate-gateway/cloud.json`. `bce-sessionid` is required — it is
httpOnly, which is exactly why the paste comes from DevTools → Network, not `document.cookie`.
The panel route (`/api/dumate-gateway/cloud`, GET/POST/DELETE) only ever returns a sha256
fingerprint prefix and a pair count; the raw header never travels back.

Integration is deliberately one seam: `setCloudMode({token})` in `discovery.js` makes
`readCatalog()` return `{baseURL: CLOUD_GATEWAY_BASE, apiKey: <thunk>, cloud: true}`, and
`openai-client.js` awaits `apiKey` when it is a function (a rejected thunk becomes an
`AUTH` failure; a 401 response calls `thunk.invalidate()`). Every caller — the adapter,
the HTTP gateway, try/verify routes — already went through those two functions, so they needed no
change beyond passing the thunk through. `adapter.reachableCatalog()` returns a cloud catalog
without probing: there is no loopback port, and a TCP connect to port 443 would prove nothing about
the cookie.

Token minting (`createCloudToken`) is a single-flight cache keyed by the cookie header:
concurrent chats share one exchange, hits within five minutes of expiry reuse the cache, and
`invalidate()` (new paste, 401, forget) drops it. Nothing runs on a timer. Expired sessions
surface as `login-expired` from three verdicts: a 3xx (the fetch is `redirect: 'manual'`
on purpose — following it would resend the cookie to the login page), an HTML login page at 200, or
`code !== 0` with a re-login message. All other failures keep distinct codes (`network`,
`timeout`, `token`) so the panel can say which happened.

The model list prefers a live desktop `opencode.json` when one exists on the same machine and
falls back to `models.cloud.json`, a committed snapshot regenerated with
`tools/snapshot-cloud-models.mjs`. A missing cookie does **not** empty the catalog: the picker
still lists models, and the first chat fails with a clear `no-cookie` AUTH error instead.

Points/check-in is not wired into cloud mode on purpose — an automated daily claim from a new
client shape is the kind of pattern upstream risk control looks for, and the session file it reads
is a desktop artifact anyway.

## Tool calls

`tools` are forwarded unchanged and `tool_calls` come back, but DuMate's proxy does not keep one
call on one index: the chunk that carries `id` and `name` is `index: 0`, while the argument JSON
pieces that follow are `index: 1`, `1`, … with no id and no name. A client that groups deltas by
index (the OpenAI SDKs, and DSH's own streaming parser) would see several nameless calls and lose
the arguments, so `src/upstream/openai-client.js` folds the fragments back into one event per call
before anything else sees them. Two real calls stay two: a fragment that carries an id starts a new
call. `test/tool-calls.mjs` pins the behaviour against a fake upstream, and the same merge is
verified against the real backend.

## Images

The harness never puts image bytes on the wire: an `image` block carries an opaque
`ImageAttachmentRef` (`attachmentId`, `mediaType`, dimensions) and the durable binary lives in the
`attachments` service. The adapter therefore asks the host for a `data:` URL per block
(`ctx.get('attachments').readImage(ref)`), and `src/messages.js` places the result next to the text
as an OpenAI `image_url` part. Any failure — no service, an offloaded block, bytes over 4 MB, a
storage error — degrades to the `[image attachment]` placeholder instead of failing the turn.

Only models that declare the `image` input modality receive pictures; the picker already reflects
DuMate's own `modalities.input`. Verified against the real backend: a 76 KB screenshot goes through
as one image part and the model describes its contents (`prompt_tokens` 1022 for that request).

## Daily check-in and points

The desktop app's "sign in for points" button is a plain console call, so the plugin can do it
without the window. Three facts make it possible:

- the session lives in `%APPDATA%\qianfan-desktop-app`: `.cookie-key` (32 raw bytes) plus `auth.json`,
  whose `cookies` field is `base64(iv|tag|ciphertext)` under AES-256-GCM;
- the console wants the app's headers, one of which is derived, not stored: `csrftoken` is the
  `bce-user-info` cookie value with its quotes stripped (`extractCsrfToken` in `app.asar`);
- the endpoints are `GET /api/dumate/points/loginBonusInfo` (today's state),
  `POST /api/dumate/points/loginBonus` (the claim) and `GET /api/dumate/points/quota_overview`
  (balance), all on `https://console.bce.baidu.com`, called directly — not through the two local
  binaries, which do not expose these routes.

`src/upstream/points.js` reads and decrypts the session, sends `csrftoken` plus the app's header set,
and classifies failures into sentences. `src/host/points-route.js` exposes it at
`/api/dumate-gateway/points` for the panel; the auto check-in after a headless start is
fire-and-forget and never blocks a turn.

The console session expires on its own schedule (this install: login 2026-11-15, stale by
2026-12-03). Reads keep working with an expired session, writes do not — the claim answers HTTP 200
`{success: false, message: {global: "登录凭证已过期，请重新登录"}}`, which `points.js` classifies as
`login-expired`.

Since 0.0.10 the check-in renews that session by itself (`points.autoRefreshSession`, on by
default). The renewal is *not* a scripted login: `src/upstream/session-refresh.js` starts the
machine's own Chrome (or Edge) with `--headless=new` and a throwaway `--user-data-dir`, injects the
stored cookies over CDP (`Network.setCookies`), loads `console.bce.baidu.com/` once and waits for
the SPA to run its own silent SSO refresh — the same thing that happens when the desktop app opens
its window. It then harvests the live jar (`Network.getCookies`), kills the browser, deletes the
profile, and `checkIn` retries the claim once with the renewed credentials (which are also adopted
as the cookie cache, so later reads use the fresh jar too). If the renewal fails — no browser
found, CDP never came up, empty jar — the original `login-expired` sentence is returned unchanged
and the renewal error is logged only. Verified live on 2026-12-06: the headless pass minted fresh
`bce-sessionid`/`bce-passport-stoken` cookies and the retried claim returned
`{code: 0, success: true, result: true}` with no desktop app running.

`points.chromePath` overrides the browser location; without it the well-known Chrome and Edge
install paths are probed in order. `points.autoRefreshSession: false` restores the old behaviour:
report `login-expired` and ask for one sign-in in the desktop app.

### The Cookie header has to be the app's, byte for byte

`login-expired` is also what the console answers when the *header* is not what the app would have
sent, even with a perfectly live session. Fixed in 0.0.11 after a real account hit it: every read
worked (`quota_overview`, `loginBonusInfo`, `records/usage`), only the claim came back
`{success: false, message: {global: "登录凭证已过期，请重新登录"}}`, and one headless renewal did not
change it. Three deviations from `app.asar`, all in `credentialsFromCookies`:

1. **No domain filter.** The stored jar spans eight domains (`.baidu.com`, `.bce.baidu.com`,
   `.passport.baidu.com`, `cas.baidu.com`, `xlab.baidu.com`, …). The app builds the header per URL
   (`buildCookieHeader` → `getCookiesForUrl`): strip a leading dot, keep only `host === domain ||
   host.endsWith('.' + domain)`. Sending all 50 cookies instead of the 29 that apply put a second
   `BDUSS` in the header — this machine holds one for `.baidu.com` and one for another domain at
   once — and a duplicate name makes the console treat the request as a different account.
2. **No expiry filter.** `filterExpiredCookies` drops records whose numeric `expirationDate` has
   passed; session cookies (no expiry) stay. Here that is `BCE_MONITOR_TRACK_SESSION_ID` and `ab_sr`.
3. **Empty values were skipped.** The live jar carries `__bce-console-referrer__=` with nothing
   after the `=`, and the app sends that pair. Dropping it is the difference between the failing
   header (28 pairs, 1727 bytes) and the working one (29 pairs, 1746 bytes) — the same session,
   the same `csrftoken`, the same `X-Dumate-Device-Id`.

Quoting also follows the app: strip surrounding quotes from the value first, then re-add them only
if the result holds one of `: | ; =` or whitespace. So `bce-user-info` is sent as `bce-user-info=…`
while `STOKEN="has space"` keeps its quotes, and `csrftoken` is that same stripped value.
`cookieAppliesToHost` and `dropExpiredCookies` are exported and `credentialsFromJar` uses the same
pair, so the renewed jar from a headless pass is filtered identically before the retry.
`test/points.mjs` pins all three rules plus the host-scoped view (`readCookieHeader(dir, host)`);
verified live on 2026-12-08 — the claim returned `{code: 0, success: true, result: true}` and
`loginBonusInfo` went `hasIssued: false, totalTimes: 4` → `true, 5` with `signInDays` gaining
`2026-12-08`.

Also note what this does *not* touch: no model quota is spent (the console bonus is separate), the
cookie file never leaves the machine, and `points.enabled: false` removes every console call.

## Thinking control

DuMate has exactly one thinking switch, and it is not the one the OpenAI API documents. Measured
against the live proxy with `reasoning_tokens` as the observable (`deepseek-v41-flash`, 24-token
budgets and a fixed prompt unless noted):

| Attempted control | Result |
| --- | --- |
| `reasoning_effort: "high"` vs `"low"` | accepted, ignored — 19 reasoning tokens either way |
| `enable_thinking` | ignored |
| `thinking_budget`, `thinking_budget_tokens`, `thinking_token_budget` | ignored |
| `chat_template_kwargs` | ignored |
| `thinking: {type: "enabled", budget_tokens: 256}` vs `16384` | budget ignored — ~130 reasoning tokens both ways, and the direction is not even consistent across models (deepseek-v41-flash 136/129, glm-53 116/136, deepseek-v4-pro 193/116, qwen3.8-max 163/61) |
| **`thinking: {type: "disabled"}`** | **works** — no `reasoning_content`, `completion_tokens` 21 → 2 |
| `thinking: {type: "enabled"}` | works, and matches the no-field default |

So the adapter offers two levels, never a ladder: `Off` sends `{type: 'disabled'}`, `On` sends
`{type: 'enabled'}`, and an untouched selector sends no field at all. `src/reasoning.js` owns the
mapping; `resolveModel()` exposes the list to the picker through the harness's
`LlmModelReasoningInfo`, and the HTTP gateway translates `reasoning_effort` (OpenAI) and
`thinking` (Anthropic) onto the same two values.

**No `defaultEffort` is declared on purpose.** The harness materializes a declared default into
every request, so declaring `on` would add a `thinking` field to every call — including sessions
where nobody has ever opened the picker — changing existing behaviour to gain nothing, because the
upstream already thinks by default. Leaving it absent keeps "nothing selected" meaning "nothing
sent".

Per-model behaviour, all 17 curated models probed with `{type: 'disabled'}`:

- **obeys**: `deepseek-v4-flash-0731`, `deepseek-v4-pro`, `deepseek-v41-flash`, `doubao-seed-2-0-pro`,
  `ernie-4.5-turbo-vl-32k`, `qwen2.5-vl-32b-instruct`, `qwen3.5-27b`, `qwen3.5-35b-a3b` (which had
  no reasoning to begin with), `qwen3.5-397b-a17b`, `qwen3.8-max`, `qwen38-flash`, `qwen4-max`,
  `model-text`;
- **partly obeys** — still emits a little reasoning: `glm-53`, `glm-53-flash`, `kimi-k31` (32–41
  reasoning tokens with a non-empty `reasoning_content`); their Off text says so;
- **refuses** `Off`: `kimi-k3`, reproducible 400 `invalid temperature: only 0.6 is allowed for this
  model` (the backend forwards that error from `tp.sdns.baidu.com`), which pinning
  `temperature: 0.6` did not fix — so that model shows a single `On` level instead of a broken
  option.

`{type: 'enabled'}` is accepted by every model.

## Requirements

- DeepSeek Harness 0.2.2 or newer.
- Node.js 22 or newer on the host.
- The DuMate desktop app installed and running on the same machine (or installed, signed in once, and
  used through headless mode).

## Limits

- Talks only to the loopback DuMate proxy; never exposes the gateway beyond the local machine.
- Sends no credentials: the loopback chat endpoint needs none, and the in-app key is neither read nor stored.
- DuMate rate-limits rapid repeated requests; a burst of test calls can surface `RATE_LIMIT`.
- Headless mode cannot run on a machine that has never signed in to DuMate: it reuses the stored
  account rather than asking for one.

### Usage numbers and the host's own statistics

The ledger splits the prompt into three disjoint buckets, exactly like the host's
`TokenUsage`: `input_tokens` is uncached input only, and `cache_read_tokens` /
`cache_write_tokens` are counted separately. The panel's total adds all three plus
output, which is what Settings → Usage prints; a panel that showed only uncached
input would read about thirty times smaller than that page once prompt caching
kicks in.

Two processes share `~/.dsh/dumate-gateway/usage.json` (the host plugin and the
loopback HTTP gateway), so each write re-reads the file when its mtime changed and
merges counters with `max` rather than clobbering the other writer's rows.

Rows written before 0.0.3 lack the cache keys and read as zero. They can be
recovered from the DSH session logs, which record the full per-call usage
attributed to the provider:

```bash
node tools/backfill-cache.mjs           # dry run: shows each day's before/after
node tools/backfill-cache.mjs --write   # writes usage-recovered.json
```

The recovery lands in `~/.dsh/dumate-gateway/usage-recovered.json`, not in
`usage.json`, and the usage module folds it in on every read. That separation is
deliberate: a host process still running a pre-0.0.3 release rewrites
`usage.json` from its own memory on each request, so anything written to that
file from outside disappears on the next call. A file the old code never heard of
survives until the process is restarted.

### Signing in once is enough

Headless mode reads the account the desktop app stored in
`%APPDATA%\qianfan-desktop-app\auth.json` (an `accountProfiles` entry plus the
session cookies the app keeps beside it). Two consequences:

- You sign in **once** in the desktop app; after that the window can stay closed.
  The background backend refreshes those cookies itself — on this machine
  `auth.json` was rewritten while only the two headless processes were running.
- Open the desktop app again only if the session actually lapses (the panel shows
  `signedIn: false`), you switch accounts, or the app data directory is removed.
  A machine that has never signed in cannot use headless mode at all.
