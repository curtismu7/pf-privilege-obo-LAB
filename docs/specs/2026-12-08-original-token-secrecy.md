# Original-token secrecy spec

**Status:** implemented; final verification in progress. **Owner:** curtismu7. **Tier:** 2.

This supersedes the original-token-display exception in `2026-12-08-console-and-two-token-evidence.md`.

## Goal
A Real run must never expose the original subject, exchanged access or actor access token to the browser, saved evidence or logs. The only replacement-token display comes from backend `whoami` claims.

## Acceptance criteria (runnable checks)
1. For each of `agent`, `gateway` and `actor`, a stubbed `POST /api/real/obo/run` response contains neither `/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/` nor `/Bearer [A-Za-z0-9._-]{30,}/`. No original token raw value or decode is returned, including opaque tokens.
2. The same whole-response check passes for `buildRealEvidence`, Save run JSON and `buildRunRecord`/`observeRealRun`. Request/header names remain; bearer values are `Bearer [hidden]`. Backend `sub`, `act`, `aud`, `scope`, `iss` and `client_id` claim facts remain.
3. Gateway and actor token views derive exactly one entry, `New token (backend claims only)`, containing only backend claims. Agent has none and explains why. One statement says sent tokens are not shown; no raw-token card or original-token decode remains.
4. Real summaries, frame details, footer and `oboReal.js` family comments no longer say originals are shown raw/decoded.
5. A server-computed `What changed` panel compares mapped `sub`, `aud`, `scope`, `iss`, `client_id` and `act` claim values from original subject/actor tokens internally against backend claims. Only those claim facts leave the server. Status is Unchanged, Changed, Added or Not reported; absent backend claims say "not reported by the backend". `exp`, `iat` and `jti` are named as omitted. Agent-side says "No new token from the gateway". Mock actor uses its existing scenario claim data and is labelled simulated; ordinary Pass Agent Token makes no replacement-token claim.
6. Console Active Tokens and Details Tokens show the New-token claims and What changed beside them. The pinned Console/Tokens kits remain byte-identical; a lab-owned wrapper/extension point supplies the panel.
7. Existing Real OAuth requests to the stubs remain unchanged; exact CONTROL semantics and all Mock behavior remain unchanged. No pinned shared kit is edited.

## Unhappy paths
Opaque or malformed originals remain hidden; hostile response reflections remain withheld/fail closed; missing or refused issuance makes no token card; owner-only live tenant checks are not replaced by stubs.

## Out of scope
Tenant calls or changes, deployment, merge, shared-kit edits, new credentials or dependencies.

## Protected / must not break
The network operations, backend claims, CONTROL outcomes, shared Console/Details behavior and byte-pinned kits.

## Verification plan
New failing-first whole-response regressions; adapted existing regressions; full tests/pins/build/doctor/audit; synthetic Chromium at 1600/375; independent exact-diff review; push without merge and wait for CI on the exact head.
