# pf-privilege-obo-LAB

Tier: Demo

Demo-tier standalone lab: the **PingFederate → Privilege on-behalf-of (OBO) chain**, simulated in Mock and live in Real.
An AI agent acts for a signed-in user; the lab shows how the user's identity, the agent's identity
and Privilege's enforcement fit together on one screen, plus the twelve issues we hit building it
for real.

## What it shows

1. User signs in (PingFederate SSO) — subject token proves the user.
2. RFC 8693 token exchange — OBO token: `sub` = user, `act.sub` = agent, `aud` = the agent app URL.
3. Privilege NHI check — issuer/JWKS, exact audience, required claims (`act.sub`, `client_id`), max lifetime.
4. Grant check — tools per agent app, tiered by token scope.
5. Cedar AI policy — one tool blocked unless the token carries the scope, and unless `act.sub` is the approved agent (the claims form is validated on the real console, simulated here).
6. Pass Agent Token — the token is forwarded unchanged; the backend verifies it itself.

Twelve scenarios: the nine original outcomes (happy path read + admin tiers, Cedar block by scope, Cedar block by `act.sub` of a second trusted agent, `act` emitted as text, wrong
audience, no matching grant, garbage bearer, autonomous shape with no user or `act`), plus the grouped **Two tokens (actor)** choice with **One token**, **Two tokens** and **Garbage actor** outcomes.

The actor choice models gateway OBO, not the original Pass Agent Token chain. `sub` stays the person. The gateway's outer `act` names the actor (its own identity when no actor token is sent; the agent client when `X-Actor-Token` is sent), with the agent nested inside it. The agent's first exchange does not include `actor_token`; only the gateway receives that separately issued token. The same PingFederate client issues both the agent's delegated token and the actor's `client_credentials` token; PingFederate—not the gateway—validates the actor during the gateway's exchange. This demonstrates no `may_act` rule, SPIRE actor or raw-user subject token.

All three Mock actor outcomes are computed in-process and explicitly labelled simulated. Header values are placeholders, not raw tokens. A garbage actor produces the expected HTTP 502 exchange refusal and no backend `whoami`.

Under each run the page shows **What Privilege did** (the family's shared trace panel): the request
the agent sent to the simulated gateway, the reply, and the checks computed by the lab. Original scenarios show
workload token, grant, Cedar and backend; actor scenarios instead show the actor issuance, gateway exchange and
backend when reached, with no fabricated Pass Agent Token checks. Unreached original checks are `skipped`. No raw token appears in a trace.

The Issues panel is the customer story: what Privilege does here, what it can't (yet), and every
trap that cost us time — with the fix for each.

## Console and Agent + Evidence

The landing view is the shared **Console**: request-flow diagram, presets, persistent Chat, Agent activity and Active Tokens. **Show details** opens the same run's Agent + Evidence views: **Sequence**, **Movie reel**, **Topology**, **Tokens** and **Flow**, with Run record off by default. **All prompts** covers every Mock scenario and, in Real mode, every `Real:` flow. Presets fill and send the prompt immediately; exact composer text also runs, while unknown text starts nothing. There is no model and no new credential or setting.

Evidence projects the existing run results without adding checks. Mock includes its skipped checks, explicitly marked not-run, and never invents issuer operations for the made-up-bearer or two-token actor controls. Real derives hops only from returned frames and marks skipped frames as not reached with no check claimed. Original issued tokens and their decodes remain server-side; only the New token's backend-reported claims and the mapped claim comparison are displayed. Raw Real frames retain their numbered request/response inspector; **Teaching + logs** retains the opening lesson, Steps, simulated run, trace and observability, with the talk track in the header. Switching Console/Details retains the conversation, draft and evidence; Reset clears every tab. Completed Mock results rebuild on reload. Real is never replayed, and selecting Real alone issues no tokens.

The `agent-run`, `evidence`, `diagram-kit`, `top-menu`, `error-boundary` and `hop-detail` files are vendored byte for byte from AI-DEMO-Standalone `7ef5533a29f9798fa8d3698edda88f6a36294c36`. `npm run test:pins` verifies them against that immutable commit; `npm run test:web` runs the unchanged pinned Console tests in an external monorepo-shaped harness.

## Run

```bash
npm ci
npm test          # server (node --test) + web (vitest) + repo checks
npm run doctor    # spins a throwaway server on 17812 and proves the mock chain
npm run build     # vite build -> dist/
npm start         # http://localhost:7812
```

Docker (OrbStack only, never Docker Desktop):

```bash
docker compose up --build -d     # publishes 127.0.0.1:7812 only
```

## Modes (rule 19)

Mock / Real toggle in the header.

- **Mock** (default): the simulated chain above. Everything runs in-process against `.example` hosts; nothing leaves the
  machine. Mock tokens are labelled (`mock: true`).
- **Real**: one live on-behalf-of run against your own tenant, shown as numbered frames (open one for what was sent,
  what came back, backend-only New-token claims and a server-computed **What changed** comparison, with original credential values masked and the spec notes on **Raw Real frames**). It is available only when this lab's own `.env` is filled in
  (copy `.env.example`); otherwise Real is disabled with a reason and `POST /api/mode {"source":"real"}` answers 409.
  - **Agent-side (Pass Agent Token):** sign in as a person (PingFederate pi.flow), the agent makes the RFC 8693 exchange,
    the token goes to the Privilege door, which lists tools. Optionally a made-up token is refused.
  - **Gateway OBO (Auth Mode OBO):** the same, then the gateway makes its own exchange for the backend, and a tool on the
    backend reports the claims it received (subject, audience, the nested `act` chain).
  - **Two tokens (actor):** reuses the Gateway OBO door and settings. After the normal sign-in and agent exchange, the agent client makes a separate `client_credentials` grant with `resource=<gateway door>` and `scope=mcp`. `tools/list` and then `whoami` carry `Authorization: Bearer <agent token>`, `X-Actor-Token: Bearer <actor token>` and `X-Actor-Token-Type: urn:ietf:params:oauth:token-type:access_token`. The garbage-actor control reuses a valid subject; HTTP 502 is its expected refusal and ends that control without `whoami`.
  - Real reaches only the hosts named in the settings (the PingFederate issuer and the door hosts; the netguard allows exactly those, and Mock takes them away again).
    Genuinely issued subject ID/access tokens and separate actor tokens are compared server-side but never displayed raw or decoded. Request and issuance evidence names them only as `[hidden]` / `Bearer [hidden]`. Gateway shapes show one New-token card populated only from backend `whoami` claims, beside a **What changed** comparison limited to `sub`, `aud`, `scope`, `iss`, `client_id` and `act`; an opaque or malformed compared original makes that comparison unavailable rather than implying its claims were absent. Agent-side explicitly has no replacement-token card or comparison. Passwords, client secrets, original tokens and decodes, authorization codes, PKCE verifiers and made-up control credentials stay server-side and are excluded from responses, logs, observability and Save run. Actor issuance is `info`, not an allow decision; gateway replies are `response` rows rather than product-log evidence.
    What Privilege checked is not reported as if the gateway said it: a real gateway returns no
    per-check detail, so the door frame says accepted or refused and labels the checks inferred.
  - Docker: `docker compose up --build -d` reads `.env` through compose's `env_file` (optional; needs Compose 2.24 or later). Compose treats `$` and ` #` in values specially, so single-quote a password or secret that contains them. The publish stays `127.0.0.1` only.
- The video build lives in `video/` (script first, then a sample, then the live take). The public video (recorded live in Real mode on the 5bfb4e12 tenant, monitor and laptop cuts): [release `pf-privilege-obo-lab-video-2026-11-25`](https://github.com/curtismu7/pf-privilege-obo-LAB/releases/tag/pf-privilege-obo-lab-video-2026-11-25).

## What each layer logged for this run (rule 27)

On **Teaching + logs**, under the run the page shows `RunObservability`, the family's shared panel (vendored byte for byte from AI-DEMO-Standalone `shared/run-observability`:
`web/src/run-observability/`, the core `server/src/runObservability.js`, the log readers `server/src/runObservabilityReaders.js` and
`scripts/run-observability-checkPin.mjs`, pinned by `run-observability.sha256`; `test/run-observability.test.js` calls `checkPin`). It lists, for the
latest run in the current mode, what each of six layers (person, agent, Authorize, Privilege, agent gateway, resource server) left behind, in time
order, each row with an origin: `simulated` (Mock: the lab's own mock computed it), `response` (Real: a reply the lab received, never presented as a
log line), `logged` (Real: a line read from the product's own log) or `not-logged` (no line was found; the product may not log this event).

- **The lab's own decisions** are written to stdout, one line each: `[time] INFO: pf-privilege-obo-lab decision layer=… check=… actor=… result=passed|stopped|unclear mode=…`.
  No token, ever. The lines use none of the words the family's matchers read, so a lab line can never become a `logged` row on the wrong layer.
- **Mock** rows: original scenarios show the sign-in, exchange, workload-identity check, grant, AI policy and backend that `runChain` reached;
  actor scenarios instead show the sign-in, agent exchange, simulated actor issuance, gateway exchange and any backend reply. None claims product-log evidence.
  An earlier refusal leaves later layers `not-logged`; a garbage actor has no backend row.
- **Real** rows: one `response` row per frame the run received (PingFederate's sign-in and exchange replies, the door's status, the backend's report), plus any `logged` row the
  Elasticsearch reader finds. Without `RUN_OBS_ES_URL` and `RUN_OBS_ES_READ_APIKEY` the log layers say `unreachable` and what to set; the lab keeps working.
- **Outcomes**: only a policy point's decision is `allowed` or `refused` (the exchange, the workload-identity check, the grant, Cedar, the door, the backend). A sign-in or a client-credentials issuance is `info`
  (an issuance, not a decision), and `info` is never counted as a pass. PingFederate's exchange is `refused` only for `invalid_grant`, `invalid_target`, `invalid_scope` and `access_denied`; `invalid_client`,
  `invalid_request` and any other 4xx are a configuration or request problem (`info`). `GET /api/run-observability?runId=<id>` answers that run's record if it is one of the last three runs of the current mode
  (otherwise 204, reason in the `X-Run-Observability-Note` header); without `runId` it answers the newest finished run. In Real the made-up-credential **control** row (the lab sends it on purpose and
  the door is expected to refuse it) is a genuine door `refused` and **is counted in the summary**; its row says it is the lab's control. A Real record is kept for 10 seconds per run (it costs up to seven
  Elasticsearch searches), Reset drops it, and the page's Re-read (`?fresh=1`) rebuilds it. A Real run still in progress blocks a mode switch (409 `run_in_progress`).
- **What is `not-logged` today**: the person's sign-in (PingFederate's `audit.log` is not shipped to stdout), Authorize (this lab does not call it), and a gateway refusal
  (no refusal line is confirmed in any gateway log yet). A missing line is never turned into a row.
- **Where the logs live and stream** (the panel's collapsible block says the same): this lab's stdout, then the collector to `demo-logs-<service>`; PingFederate container stdout
  to `ping-logs-pingfederate`; the Privilege gateway's `cyonproxy.log` (local) or the SIEM index `ping-siem-events-v2` and the console Activity Logs (hosted); the backend MCP server's stdout.
- **Settings** (both empty by default, in `.env.example` and passed through `docker-compose.yml`): `RUN_OBS_ES_URL` (a loopback Elasticsearch origin; inside the container loopback is the
  container, so use a forwarder in the lab's network namespace) and `RUN_OBS_ES_READ_APIKEY` (a read-only key; never returned, logged or put in an error). The compose file does **not** mount the
  Docker socket; the shipped compose file adds no forwarder, so in Docker the log layers read `unreachable` until you add one; the Docker reader (`RUN_OBS_DOCKER=1`) is for a throwaway ad-hoc override only. The reader's call goes through the netguard, which lets loopback through and nothing else.

## Safety

- Loopback-only host bind (0.0.0.0 inside the container only because Docker routes via eth0;
  the host publish is pinned to `127.0.0.1`).
- Host allowlist (`LAB_ALLOWED_HOSTS`) + same-origin write guard + JSON-only writes (415).
- Mock: zero real outbound calls. Real: only the hosts named in your own `.env`. No identifiers from other projects in the repo. No secrets.

## Tests

- `test/server.test.js` — chain scenarios, host/origin guards and token hygiene, including the one-token, two-token and garbage-actor Mock outcomes.
- `test/gateway-trace.test.js` + `test/gateway-trace-panel.test.jsx` (and the vendored
  `web/src/gateway-trace/gateway-trace.test.jsx`) — the vendored files' sha256 pin, the trace of
  every scenario through `assertTrace`, no token in a trace, and the panel in the page.
- `test/web.test.jsx` + `test/flowsim-logic.test.jsx` — mode modal, mode toggle,
  theme picker, scenario runs, Reset semantics, scenario-tool precedence and all three Mock actor outcomes.
- `test/obo-real.test.js` + `test/real-obo.test.jsx` — fully stubbed Real traffic, actor headers and refusal boundaries, and the Real page. No tenant is contacted.

## Attribution

Documents the setup measured in the parent demo repository's `privilege/PF-OBO-WITH-PINGFEDERATE-SETUP.md`.
All content here is synthetic (`.example` hosts, invented users).

---

## If the Privilege desktop agent shows "unregistered"

The PingOne Privilege **desktop app** (the one serving the local console at
local port 8643) stays registered with the Ping cloud through a background
agent (`ping-helper`). When that agent's device record is deleted or unapproved on the cloud
side, every Privilege app on this machine loses Real mode: the local console stops serving,
connections time out, and the desktop app shows the agent as **unregistered**.

### How to tell this is what happened

1. **The desktop app says the agent is unregistered** (banner or the agent status panel), or its
   diagnostics print `✖ Found N errors` with `Device … not found`.
2. **The local console is down with it**: the local console on port 8643 does not answer
   (connection refused / timeout) even though the PingOne Privilege app is running.
3. **The agent log loops on one error.** Check `/Library/Logs/Procyon/procyon-agent.log`:

   ```
   Error getting the device: HTTP error: 500 Internal Server Error
   Body: { "error": "Device <base64-id> not found", "code": 2, ... }
   ```

   repeated every ~2 seconds. That single line is the tell: the agent is asking the cloud
   about a device record the cloud no longer has. (A one-off is harmless — it is the endless
   repetition that means unregistered.)

### Why it happens

- The cloud side **deletes or disables the device record** (an admin action in the console, a
  tenant sync, or a guard tripping after network churn). The agent cannot re-create it by
  itself: it re-registers only on an enable/disable cycle, and re-registration **waits for a
  human to approve the new device** in the console.
- Network/VPN blips to the Privilege cloud service host (`lookup … no such host` in the same log) force
  re-registrations and can churn the device identity, making the window for this bigger.

### How to fix it

1. Open the **PingOne Privilege** desktop app and make sure it is running.
2. Sign in to the **cloud console** (the PingOne cloud console, with `?env=<your-privilege-env-id>` for your Privilege environment)
   → launch **PingOne Privilege** → open the **Devices** page.
3. Find this machine's device (`DeviceName: mac-…`, type MAC). It is either:
   - **pending approval** — click **Approve** (the agent's certificate request is waiting;
     this is the usual state after a delete), or
   - **missing entirely** — in the desktop app toggle the agent **off and on** (or quit and
     reopen the app) so it mints a fresh certificate request, then approve it in the console.
4. The agent picks up the approval within seconds (watch
   `/Library/Logs/Procyon/procyon-agent.log` for `Device registered with controller`), and the
   local console on port 8643 starts serving again. Real mode in this app works
   immediately after — no restart of the app needed.

### If it comes back

The device being deleted repeatedly is a **console-side action** (admin, sync sweep, or a
server-side guard after repeated network drops). Note the times from
`grep "Delete request recieved" /Library/Logs/Procyon/procyon-agent*.log` and raise it with
 whoever administers the Privilege tenant — re-approving treats the symptom; the deletes have
 to stop for it to stay fixed.


---

## Real mode: through the PingOne Privilege gateway

The lab's server has one route that makes a live call through the PingOne Privilege gateway (the origin in
`PFO_GW_URL`) with an agent access key from the shared settings
file (`~/Development/.env`, or the file `STANDALONE_ENV` names). The page's Real view runs the live OBO run instead; the gateway-check card is drawn only in Mock, where the netguard refuses the call.

**Privilege objects this lab uses:** the Agentic App `lab-agg-limited` — the gateway's
MCP aggregate with a tool filter — at client path `/lab-agg-limited/mcp`, called with the
agent access key `PFO_GW_KEY_LAB_AGENT` (write-only, never shown). **What the route does:** the
**Privilege gateway check** (`POST /api/gateway-check`): one live `tools/list` through the
Agentic App,
then one `tools/call` probe of a tool no policy grants, so you see the gateway's own refusal
shape. Settings keys: `PFO_GW_URL`, `PFO_GW_APPS`, `PFO_GW_KEY_<NAME>`.
