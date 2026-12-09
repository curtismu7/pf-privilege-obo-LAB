# PingFederate OBO Console and two-token evidence spec

**Status:** implemented and locally verified; independent exact-diff review pending; live Real remains owner-run. **Owner:** curtismu7. **Tier:** 2.

## Goal
Complete this demo's shared-UI conversion: the standard Console is the landing view and Show details opens the existing complete Agent + Evidence view on the same run. Re-establish the owner's newer explicit demo requirement that the existing Real Two Tokens flow displays the separate PingFederate-issued subject and actor tokens, raw and decoded.

The current `console-then-details` standard on AI-DEMO-Standalone `7ef5533a` supersedes the earlier Agent + Decision layout. The older phase-1 and Real-correction requirements to keep original Real credentials out of the browser are deliberately superseded here only for this explicitly requested demo token display.

## Acceptance criteria (runnable checks)
1. With no saved preference, App renders the pinned shared `ConsoleViews` with the request-flow diagram, presets, persistent Chat, Agent activity, Active Tokens, current teaching pages and the unmodified full Agent + Evidence Details view. Show details does not unmount the Agent, rerun the request or lose its draft, turns, selected hop or reveal cursor; returning to Console preserves them too.
2. Kits are byte-for-byte pinned to AI-DEMO-Standalone `7ef5533a`. No lab-owned Console, shared-kit edit or alternate token framing is introduced. Existing Story, menu, modes, Reset, Teaching + logs, Raw Real frames and run record continue to work.
3. The one existing All prompts route covers every Mock scenario, all three Two Tokens outcomes and the three existing Real shapes. Preset selection fills and auto-submits the same route; unknown text issues no run request.
4. A stubbed successful Real Two Tokens run performs exactly one subject ID-token/token-exchange path, a separate `client_credentials` actor grant, then gateway calls with `Authorization: Bearer <subject access token>` and `X-Actor-Token: Bearer <actor token>`. The two raw tokens differ; `subject_token_type` remains ID token; no actor is supplied in the subject exchange.
5. Sign-in, subject exchange and actor-grant frames carry their own issued raw token plus decoded header and claims when JWT-formatted. Evidence gives those frames `Subject token (the user's)` and `Actor token (the agent's)` cards; Console Active Tokens and Details Tokens read those cards through the standard shared decoder. Raw Real frames show them with Encoded/Decoded and Header/Claims panes. Tokens in subsequent Authorization and X-Actor-Token requests show which issued token travelled there. Non-JWT/opaque values remain explicit raw unreadable values with no invented claims.
6. The gateway's replacement is still a separate New-token card containing backend-observed whoami claims, explicitly not one of the lab-held original tokens. Passwords, client secrets, authorization codes, PKCE verifiers and the deliberately made-up control credential never reach a browser response. All response projection checks fail closed on reflected credentials and unsupported values.
7. Run observability, stdout lines, correlation identifiers and persisted chat contain no token body. Details Save run is explicitly demo evidence containing the same intentionally displayed issued tokens; it never includes the withheld secrets above.
8. All current Mock and stubbed-Real failures, skips and deliberate CONTROL outcomes retain their actual words/status/evidence and refusals. Selecting Real alone does not issue tokens. Live Real remains owner-run.

## Unhappy paths (each needs a check)
- Missing/invalid issuer reply: no fabricated raw token or claims; remaining frames skip and their refusal evidence remains truthful.
- Opaque or malformed issued token: show the raw issued value as unreadable, never a fabricated decode; preserve password/secret withholding.
- Hostile upstream reflection: structured public fields and free text are checked against issued tokens and withheld credentials before browser serialization; a reflected token cannot pass through tools, backend claims, metadata, errors or request parameters.
- View switches during and after a run: no duplicate POST, reset or hidden reveal remount. Reload restores only Mock; Real never replays automatically or persists token data in chat storage.
- Narrow/long content: 375px stacking and 1600px desktop contain raw JWTs, claims and long answers without body overflow in light and dark.

## Out of scope
Live tenant/gateway calls, tenant changes, a shared-kit PR or edit, deployment, merge, video changes, new dependencies, health-contract work and generating any credential.

## Protected / must not break
The exact Real OAuth/PingFederate network operations, header placement and timeouts; all Mock scenarios and CONTROL detection; secret/password exclusion; mode honesty; no-tenant Mock startup; full Details evidence views; shared-kit pins.

## Verification plan
Focused failing-first API/projection/component regressions; existing local gate, build, doctor, pins and audit; stubbed production-browser checks for Mock and all three Real shapes including Two Tokens raw/decoded evidence and Console/Details continuity at 1600/375 light/dark; independent exact-diff review. Publish only an updated unmerged PR; the owner executes any live Real verification and approves deployment.
