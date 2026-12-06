# dsh-dumate-gateway

English | [中文](README.zh.md)

[![npm](https://img.shields.io/npm/v/dsh-dumate-gateway.svg)](https://www.npmjs.com/package/dsh-dumate-gateway) [![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Bring locally running OpenAI-compatible model services into DeepSeek Harness — starting with the
DuMate desktop app — without hand-editing a provider profile for every restart.

Unofficial and not affiliated with Baidu. It only talks to services already running on your own machine.

## Status: discovery, forwarding, the local gateway and a sidebar panel work

What works today:

- the package installs into a DSH profile as a bundle;
- the model selector lists the live DuMate model table with real context windows, read from the
  file DuMate writes on every launch — curated to chat models by default (43 raw rows collapse to
  17 chat models on the author's install), with `models.mode: all` to see everything;
- chat completions stream back with reasoning and text as separate blocks, usage before finish;
- the model selector offers a **thinking level** (Off / On) because DuMate exposes exactly one such
  switch — `thinking: {type: 'disabled' | 'enabled'}` in the request body. `reasoning_effort`,
  `enable_thinking` and every `budget_tokens` spelling were probed and leave reasoning length
  unchanged, so no fake ladder is offered; `kimi-k3` rejects `disabled` outright and therefore
  shows a single level, and a few models (`glm-53`, `glm-53-flash`, `kimi-k31`) still emit a little
  reasoning when asked to stop, which their option text says out loud (see `docs/DETAIL.md`);
- function calling passes through: `tools` go upstream and a `tool_calls` reply is folded back into
  one call per tool, even though DuMate splits a call over several SSE fragments with drifting
  indices (see `docs/DETAIL.md`);
- image input works for the models that accept it: an attached image is read from DSH's
  attachment service and sent as an `image_url` part, so a vision model really sees the picture
  (the harness otherwise only hands adapters an opaque id, and images used to reach DuMate as
  `[image attachment]` text);
- when DuMate is not running, one placeholder model explains how to start it;
- a loopback HTTP gateway serves the same upstream to ordinary clients;
- a right-sidebar panel is a small dashboard: upstream status, today's tokens with a
  cached/in/out proportion bar and a seven-day paired chart, a first-token latency sparkline, a
  test box with a one-click connection probe, quick copy actions, and two closed drawers (models,
  diagnostics) — all fed over the host's same-origin `/api/dumate-gateway/status` route (no CORS or
  CSP surprises), refreshed every 15 seconds;
- the panel can send **one small test message** — pick which model it uses from a dropdown — and
  keeps a local usage ledger: today's requests, tokens in and out, and errors, in
  `~/.dsh/dumate-gateway/usage.json` for seven days, never sent anywhere. The latency sparkline
  lives in the page's `localStorage`, not in that file. Cache-hit tokens are counted in their own
  bucket and folded into the total, so the panel's `in` figure is comparable with the host's
  Settings → Usage page, which sums cache reads into the prompt;
- a **one-click Probe** answers "is it connected right now?" with a 16-token ping, reporting the
  model it reached and first-token/total latency — or the exact reason it failed, without spending
  a real completion;
- the panel speaks the harness language: every string goes through the client locale service, so it
  follows Settings → Appearance (English is the fallback, Chinese is built in) and switches without
  a reload;
- **headless mode** starts only the two DuMate binaries the gateway needs — about 59 MB instead of
  a gigabyte — and starts nothing until a person presses **Start headless**; stopping it kills a
  pid only after confirming that pid still runs the DuMate image, and a panel warning appears when
  the desktop app and these two processes are up at once, since both write one data directory;
- **daily check-in without the window**: when a headless start succeeds the gateway claims DuMate's
  daily login bonus once, and the panel shows the balance with a **Check in** button (no-op when
  today is already claimed). It reads the session the desktop app stores in
  `%APPDATA%\qianfan-desktop-app` and calls the same console endpoint the app's own button calls;
  this is the one place outside the model path where the plugin talks to Baidu's console and it
  spends no model quota. When the stored console session has expired, the check-in renews it by
  itself: one headless pass of your installed Chrome/Edge (throwaway profile, deleted afterwards)
  lets the console page run its own silent SSO refresh — the desktop app is not needed.
  `points.autoRefreshSession: false` turns that off; then an expired session is reported and asks
  for one sign-in in the app.

![The DuMate gateway panel in the DSH right sidebar](docs/assets/sidebar-panel.png)

The test message and the Probe are the only things in the panel that spend quota, and only when a
person presses **Send** or **Probe**; everything else is local bookkeeping.

The first install needs one restart of DSH. After that, the panel picks up client-side changes on a
page refresh, and host-side changes by toggling the plugin off and on in **Plugins**.

## Account safety

This plugin is built to look exactly like you typing in DuMate, and to add no hidden traffic:

- the gateway binds `127.0.0.1` only and is never exposed to the network;
- the panel refreshes itself every 15 seconds by asking the **host**, which reads DuMate's state
  file and opens one TCP connection — no inference request, no token spend, no upstream polling;
- the only requests that reach the model service are your own chat turns; there is no retry loop,
  no keepalive and no scheduled job (a `429`/quota error is surfaced to you as-is, never retried);
- credentials stay in DuMate: the plugin reads `baseURL` and the model table from `opencode.json`,
  where the key is the literal `nokey`, and it never echoes a key.

Do not point batch jobs or unattended automation at `http://127.0.0.1:7321`: that is what turns
ordinary personal usage into the traffic pattern that gets an account flagged.

## Install from the DSH Discover index

DSH ships no central plugin index: `Plugins → Discover` lists only the index sources a person adds.
This repository publishes one, so the plugin shows up there with its icon, description and version:

```text
https://raw.githubusercontent.com/titor-jz/dsh-dumate-gateway/main/market/index.json
```

1. `Plugins` → **Experimental plugins** → switch on **Custom plugin indexes**.
2. Open the **Discover** tab → **Add index source** → paste the URL above.
3. Select **DuMate gateway** → **Install**. It installs `dsh-dumate-gateway` from npm.

Without an index you can still install it directly: `Plugins` → **Add plugin** → paste
`dsh-dumate-gateway` (npm), or `git+https://github.com/titor-jz/dsh-dumate-gateway.git`, or point the
dialog at a local checkout.

## Install

DeepSeek Harness → **Plugins** → **Add plugin** → paste `dsh-dumate-gateway` (npm) or pick this
directory. Host-only bundle: no build step, no dependencies, no install scripts. The HTTP gateway
starts with the plugin on `http://127.0.0.1:7321`.

## Use it from other clients

```bash
curl -s http://127.0.0.1:7321/health
curl -s http://127.0.0.1:7321/v1/models

curl -N http://127.0.0.1:7321/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{"model":"deepseek-v4-flash-0731","messages":[{"role":"user","content":"hi"}],"stream":true}'
```

Anthropic-shaped clients (for example Claude Code pointed at the gateway) can call
`POST /v1/messages`; text and stop reasons are forwarded, and `thinking: {type: 'disabled'}`
turns upstream reasoning off (the reasoning text itself is not relayed back as thinking blocks).
OpenAI-shaped callers get the same switch through `reasoning_effort: "none"`.

## Optional: a provider row on Settings → Models

That page lists providers that need an API key or a base URL, and it only renders rows backed by a
settings namespace (`llm-deepseek` or `llm-pi-ai`); a plain adapter route such as this plugin's
`gateway` provider is filtered out, and a third-party namespace would render read-only anyway. So
the supported way to get an editable row there is the page's own custom-provider flow:

1. Settings → Models → **Add model provider** → **Custom model API**.
2. API address `http://127.0.0.1:7321/v1`, protocol `openai-completions`.
3. API key: any placeholder such as `nokey` — the loopback gateway does not check it unless
   `http.token` is configured.
4. Press the discovery button; the model list comes from `GET /v1/models`.

Trade-off: DSH then talks to the gateway through its own pi-ai adapter, not through this plugin's
adapter, so the model selector shows both groups — the "DuMate gateway" group (curated,
no key needed) and the custom provider you added. Use the plugin group for everyday work; the
custom row is there when you want the gateway managed from that page.

Set `http.token` in the plugin config to require `Authorization: Bearer <token>` (or `x-api-key`)
on every route except CORS preflight. The gateway only listens on `127.0.0.1`, and only echoes CORS
for loopback origins, so the DSH web UI can read it without opening the port to the network.

## Run without the DuMate window (headless)

The desktop app is an Electron shell around two binaries that do the real work. This gateway needs
only those two, so it can start them itself — **2 processes and about 59 MB instead of 14 processes
and about a gigabyte** — with the window never opening. Streaming behaves exactly the same.

```yaml
headless:
  enabled: true         # offer the panel's Start button, and start on load
  autoStart: false      # true → start it on plugin load; false → only the button does
  baseProxyPort: 53231  # any two free loopback ports
  mainServerPort: 53232
  stopOnUnload: false   # true → unloading the plugin also stops the backend
```

What it does, and what it deliberately does not:

- it reuses the account you already signed in with, by reading `auth.json` — it never asks for
  credentials and cannot work on a machine that never signed in to DuMate;
- it starts `dumate-base-proxy.exe` and `dumate-main-server.exe` from the installed app, with the
  working directory the backend expects; nothing is downloaded, patched or modified;
- it hands the backend the same proxy environment the Electron shell does —
  `HTTP(S)_PROXY` pointing at the base proxy, with the launch nonce as the proxy password. That is
  not cosmetic: the backend reaches Baidu's gateway *through* that proxy, which resolves the
  hostname. Without it, the backend falls back to the machine's resolver, and an unreliable one
  shows up as `failed to forward request to upstream` on some runs while everything else looks
  healthy. This was a real bug here until 0.0.5;
- it does nothing while the desktop app is running: the app wins, and headless owns separate ports;
- a failed start is not retried on every message (one attempt per minute at most), so a chat retry
  never becomes a spawn storm.

Start or stop it from the panel card; nothing is launched on page load or on the first chat request unless `autoStart` is set to `true`. The two log files
land in `~/.dsh/dumate-gateway/logs`; errors from a failed start are shown in the panel verbatim.

## Cloud mode (no desktop app at all)

Headless still needs a machine that signed in to DuMate, because it starts the app's own binaries.
**Cloud mode needs none of that**: it talks to the same server-side gateway the desktop app uses,
directly over HTTPS. This is the install path for a phone running DSH Go, or any box where the
desktop app cannot run.

```yaml
upstream: cloud
```

Then paste the DuMate console cookie **once**, in the panel's *Cloud upstream* card:

1. open `dumate.baidu.com` in any browser and sign in;
2. press F12 → **Network**, pick any request to `dumate-svc.baidu.com`;
3. copy the whole **Cookie** request header (right-click → Copy value) and paste it into the card.

What happens with it, and what does not:

- the cookie is stored owner-only (`0600`) at `<DSH_HOME>/dumate-gateway/cloud.json` and
  exchanged for a short-lived gateway token (`GET /api/dumate/app/token/get` on the console),
  cached until five minutes before its ~14 h expiry. Chats then go to
  `https://dumate-svc.baidu.com/gateway/apis/v1/chat/completions` with that bearer token;
- the cookie never leaves the machine except to Baidu, and never travels back to the panel — the
  card only ever shows a 12-hex fingerprint and a count;
- nothing runs on a timer: the token is minted lazily on the first chat that needs it, and a 401
  invalidates the cache so the next one re-exchanges;
- when the console session expires (weeks), the card reports *sign-in expired* and asks for a fresh
  paste — **Replace cookie** — and *Forget cookie* deletes the stored header;
- the model list comes from the desktop state file when one exists on the same machine, otherwise
  from `models.cloud.json`, a snapshot committed with the package;
- the loopback HTTP gateway (`http`) and the panel keep working unchanged: cloud mode is just a
  different upstream, so `/v1/chat/completions` on `127.0.0.1:7321` still serves any client.

Cloud mode ignores `headless` (nothing local to start) and does no TCP reachability probe (there
is no loopback port). The daily check-in is deliberately **not** wired up here: claiming a bonus on a
schedule is exactly the kind of automated behaviour that trips upstream risk control.

## Configuration

```yaml
upstream: local          # local (default: desktop app / headless) | cloud (pasted console cookie)
http:
  enabled: true          # the loopback gateway on 127.0.0.1:7321
  port: 7321
  token: null            # non-null → require Bearer / x-api-key
requireReachable: true   # false → forward even when the TCP probe fails
models:
  mode: curated          # curated (chat models only) | all (raw table, DuMate internals included)
  exclude: []            # extra keys to hide, case-insensitive substring match
headless:
  enabled: false         # true → the panel can start DuMate's two background binaries
  autoStart: false
  baseProxyPort: 53231
  mainServerPort: 53232
  stopOnUnload: false
points:
  enabled: true          # false → hide the balance card and never call the console
  autoCheckIn: true      # claim the daily bonus once after a successful headless start
  autoRefreshSession: true  # renew an expired console session headlessly (Chrome/Edge, throwaway profile)
  # chromePath: "C:\path\to\chrome.exe"   # only needed when the browser is not in a standard location
```

DuMate mixes its public chat models with internal plumbing (routing helpers, validators, embeddings,
an OCR endpoint, six auto-router levels). `curated` hides those; hiding a model never disables it —
an id you type or configure still forwards.

## Why a bundle

The plugin registers a provider route (`gateway`) on the host's LLM service. The route advertises
its catalog, resolves per-model capacity, and streams chunks in the harness `StreamChunk` protocol,
so nothing outside this package needs to know how a given local service spells its wire format.

## Known limits

- No Responses API, no Gemini `/v1beta`.
- DuMate rate-limits a user's rapid requests; a burst can surface `429 RATE_LIMIT` from the gateway.
- The DuMate port changes on every launch; the plugin reads it from the live config file, so nothing
  needs configuring — but a stale config left by a crashed run is ignored as soon as a newer one exists.
- In cloud mode the model list is a snapshot when no desktop state file exists on the machine, so a
  model Baidu added since the snapshot stays hidden until it is regenerated
  (~BT~tools/snapshot-cloud-models.mjs~BT~).

## License

MIT
