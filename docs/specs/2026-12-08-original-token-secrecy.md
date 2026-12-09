# Original-token secrecy spec

**Status:** implemented; synthetic verification complete. **Owner:** curtismu7. **Tier:** 2.

This supersedes the original-token-display exception in `2026-12-08-console-and-two-token-evidence.md`.

## Goal
A Real run must never expose the original subject, exchanged access or actor access token to the browser, saved evidence or logs. The only replacement-token display comes from backend `whoami` claims.

## Acceptance criteria (runnable checks)
1. For each of `agent`, `gateway` and `actor`, a stubbed `POST /api/real/obo/run` response contains neither `/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/` nor `/Bearer [A-Za-z0-9._-]{30,}/`. No original token raw value or decode is returned, including opaque tokens.
2. The same whole-response check passes for `buildRealEvidence`, Save run JSON and `buildRunRecord`/`observeRealRun`. Request/header names remain; bearer values are `Bearer [hidden]`. Backend `sub`, `act`, `aud`, `scope`, `iss` and `client_id` claim facts remain.
3. Gateway and actor token views derive exactly one entry, `New token (backend claims only)`, containing only backend claims. Agent has none and explains why. One statement says sent tokens are not shown; no raw-token card or original-token decode remains.
4. Real summaries, frame details, footer and `oboReal.js` family comments no longer say originals are shown raw/decoded.
5. A server-computed `What changed` panel compares mapped `sub`, `aud`, `scope`, `iss`, `client_id` and `act` claim values from the original exchanged-access token (and actor token in the actor shape) internally against backend claims. Only those claim facts leave the server. Status is Unchanged, Changed, Added or Not reported; absent backend claims say "not reported by the backend" and are omitted from the New-token card rather than filled from lab configuration. `exp`, `iat` and `jti` are named as omitted. Agent-side says "No new token from the gateway". Mock actor uses its existing scenario claim data and is labelled simulated; ordinary Pass Agent Token makes no replacement-token claim.
6. Console Active Tokens and Details Tokens show the New-token claims and What changed beside them. The pinned Console/Tokens kits remain byte-identical; a lab-owned wrapper/extension point supplies the panel.
7. Existing Real OAuth requests to the stubs remain unchanged; exact CONTROL semantics and all Mock behavior remain unchanged. No pinned shared kit is edited.

## Unhappy paths
Opaque or malformed compared originals remain hidden and withhold the comparison rather than treating unknown incoming claims as absent; hostile response reflections remain withheld/fail closed; missing or refused issuance makes no token card; owner-only live tenant checks are not replaced by stubs.

## Out of scope
Tenant calls or changes, deployment, merge, shared-kit edits, new credentials or dependencies.

## Protected / must not break
The network operations, backend claims, CONTROL outcomes, shared Console/Details behavior and byte-pinned kits.

## Verification plan
New failing-first whole-response regressions; adapted existing regressions; full tests/pins/build/doctor/audit; synthetic Chromium at 1600/375; independent exact-diff review; push without merge and wait for CI on the exact head.

## Verification result (2026-12-09)

- Local fallback gate after `air-test` exit 3 (Air unreachable): 157 server + 31 hop-detail + 3 recorder tests, 1,013 lab UI tests in 43 files and 75 pinned Console tests PASS; repository checks, production build, all pins, doctor (7/7 blocked routes), zero-vulnerability high/critical audit and `git diff --check` PASS.
- Exact-head CI `48333767904` caught a nondeterministic test fixture: the embedded-original test selected the first member of the shared `minted` set, which could be the exchange JWT rather than the subject JWT. The fixture now explicitly sets that original; production secrecy code is unchanged. The complete Real test file passed 30/30 repeated local runs, followed by the full gate above again. Independent static review of this exact test-only correction was CLEAN, confirming it reaches the existing fail-closed reflection guard and preserves all downstream secrecy assertions.
- General synthetic production Chromium: 53 checks PASS across all three Real shapes, Save run, Raw frames, Agent, Mock, Console, Details, fullscreen and 1600/375 layouts.
- Story: 14 checks PASS, including the viewer-started Real run, masked originals, no decode control and the exact multi-word scope `mcp opensearch:read`. Opaque compared originals: 4 checks PASS, retaining backend-only New-token claims with `Claim comparison unavailable`.
- Recorder rehearsal: PASS. Agent and Gateway Real flows complete, originals hidden in both, expected 401 `WWW-Authenticate` metadata challenges present, 17/17 bubbles; desktop screenshots inspected. Phone opaque/story screenshots inspected without overflow. No tenant calls were made; live Real remains owner verification.
- Independent final diff and separate recorder-delta reviews were CLEAN for P0–P3 correctness/secrecy. Both were static source reviews and did not independently execute tests or inspect the recorder result; the main-session browser rehearsal above supplies that evidence.
- Separate unchanged `video/test_story_bridge.py`: 18/19. Its `Holds` assertion expects a 10-second slide cap, whereas pinned shared `web/src/story/hold.js` caps at 15 seconds. The pinned implementation is unchanged; this pre-existing test mismatch is disclosed, not fixed here.
