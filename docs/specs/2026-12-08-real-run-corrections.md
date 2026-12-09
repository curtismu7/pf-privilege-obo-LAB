# Real run corrections — 2026-12-08

## What and for whom
Correct the owner-facing Real OBO evidence in this demo tier lab. The successful Phase 1 Agent + Evidence routing and Reset behavior stay unchanged. PR #48 receives the scoped fix and remains unmerged.

## Acceptance criteria
1. The server never serializes original subject or actor token values or their decoded token objects. Authorization and actor-parameter names remain, with values hidden before a response. Upstream error descriptions, arbitrary response bodies and raw challenge text are withheld; only allowlisted OAuth codes, validated metadata, filtered tool names and backend claims are copied. No whole-record token substitution can corrupt ordinary prose or response metadata. Raw frames, step details, Evidence and Save run all inherit this boundary.
2. Gateway and two-token Tokens views have exactly one New token card, populated only from the backend whoami response (sub, act, aud, scope, iss), with client id when returned. The card says the lab never held the new token. Agent-side says the gateway mints no replacement and has no extra token card.
3. Deliberate bad-credential and bad-actor calls are labelled CONTROL. Their skipped whoami is expected only when the exchange control ran. A completed actor CONTROL requires the exact HTTP 502 with body `backend token exchange failed\n`; completed agent/gateway CONTROL requires HTTP 401 or 403. Other refusals and a skipped CONTROL never report successful completion.
4. Evidence adds explicitly inferred gateway → PingFederate → new-token → backend hops for gateway shapes; only the whoami response is called observed.
5. Admin guidance includes the supplied Privilege snapshot policies/tools, labelled snapshot 2026-12-08, and a PingFederate panel naming aiDemoPfGwOboPolicy, pf-route-c-test and privilege-gw-obo with per-flow operations. PF host/admin-access wording uses optional lab .env settings, placeholders in .env.example.
6. Structured values use the existing colored shared JsonPane. No tenant call, Console (shared kit not on main), or pinned-kit edit.

## Unhappy paths
A failed exchange, door or whoami remains a failure and does not get a new-token card. If whoami does not complete, the control result is still visible but no backend claims are invented. Missing optional admin guidance settings use non-secret instructional fallbacks.

## Out of scope
Live Real runs and tenant changes, raw-token decoders/pasted-token tools, mock semantics, legacy diagrams, Console Views, merge/deploy.
