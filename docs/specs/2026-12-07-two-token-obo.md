# Two tokens (actor)

Date: 2026-12-07
Contract: `AI-DEMO-Standalone/docs/HANDOFF-2026-12-07-obo-two-token-demo.md`
Branch: `feat/two-token-obo`

## What and for whom

Add a two-token gateway-OBO demonstration to the existing lab for people explaining
PingFederate RFC 8693 delegation and the Privilege gateway. Preserve both existing
Real shapes and all existing Mock teaching scenarios. The new group is **Two tokens
(actor)** and shows a one-token gateway result, an explicit actor result, and a
garbage-actor refusal. It is not a UI-standard conversion.

## Acceptance criteria

- Real uses `PFO_OBO_GATEWAY_DOOR` as the `resource` for both the subject exchange
  and the agent client's `client_credentials` actor grant. The actor grant has
  `scope=mcp` and HTTP Basic client authentication. No new setting is introduced.
- Real sends the subject exchange token in `Authorization`, the actor grant token
  in `X-Actor-Token`, and the access-token URN in `X-Actor-Token-Type`. It calls
  `tools/list`, then `whoami`. It displays issued claims and headers in its frames.
- The existing refusal control keeps its one-token behaviour for older shapes. For
  the actor shape it sends the valid subject plus a garbage actor: HTTP 502 with
  the plain-text body `backend token exchange failed\n` (one trailing newline,
  content length 30) is the expected refusal. The comparison trims trailing
  whitespace and no backend response for that control is displayed. Every other
  502 remains an error. The normal valid run completes successfully first.
- Mock exposes the three labelled outcomes and corresponding claims. Its simulated
  garbage-actor gateway trace uses the same plain-text 502 as the observed live
  response. Mock traces
  and run records are computed simulations, never product-log evidence. Raw mock
  tokens never appear in run records.
- Page and docs distinguish subject from actor and say that the same PingFederate
  client issues the actor token, PingFederate validates it during the gateway's
  exchange (the gateway does not), and no may-act rule is shown. SPIRE actor
  identities and raw-user subject tokens are explicitly out of scope.
- Full gate, Docker boot, and light/dark desktop/mobile browser checks pass.
  Independent review covers the complete committed diff. The PR is ready and green
  but is not merged. Owner live validation is still required or waived.
- Review corrections: the one-token trace has no actor headers; a garbage actor is
  malformed rather than a valid token rejected by its scenario name; existing Gateway
  OBO frames make no `X-Actor-Token` claim; a non-502 actor control reports its actual
  status; actor Mock visuals and metadata describe gateway OBO, not Pass Agent Token.
  Real stubs return distinct one-token and explicit-actor backend chains.

## Unhappy paths

- Missing gateway configuration disables the actor shape and gives the existing
  409, naming `PFO_OBO_GATEWAY_DOOR`.
- Exchange, actor-issuance, timeout, and missing-token errors stop subsequent
  calls; actor-issuance failure never posts to the gateway.
- A non-200 actor response (including 502) or an invalid actor reply is an error
  unless it is the actor-shape refusal control.
- No secret or password is returned in frames, API errors, traces, or run records.
  Real observability records the actor grant as a response and `info` issuance.
- Repeated runs remain user initiated; reset and mode-switch safety are unchanged.

## Out of scope

No live tenant/gateway calls by this agent; no tenant object changes; no new
credentials; no SPIRE actors; no raw-user subject token; no consumer view; no new
video or captions; no shared-kit edits or re-vendoring; no shelf/proxy/submodule/
release changes. An independent Claude PR review remains required in addition to
this session's independent subagent; neither is approval to merge.

## Verification notes

The Claude live check on `975ab9e` passed the Agent-side, Gateway OBO, and valid
actor shapes through `whoami`. It exposed that this lab's original garbage-actor
fixture invented a JSON error; the real v1.261204 gateway on `lab-obo-pf` returned
502, `text/plain; charset=utf-8`, and `backend token exchange failed`; its recheck of
`703a5ff` corrected the exact wire body to `backend token exchange failed\n` with
content length 30. Each live-shaped fixture was changed first and the old parser
produced `run.ok=false`; first exact text and now `trimEnd()` accept the refusal.
The different-502 regression still passes. Three other defensive inputs
are synthetic, not claimed live replies: actor-issuance 400/`invalid_client`, an
issuance body without `access_token`, and actor-control 401/403 `forbidden`.
Success envelopes and backend wrappers are representative shapes from the
handoff/Postman contract, not byte-for-byte captures; the collection has no saved
response examples. These tests remain fully stubbed, never live calls by an agent.

The first contract run failed to import because the fresh worktree had no
`node_modules`; Air fallback was required when `air-test` exited 3 because the Air
hostname could not be resolved. Local heavy commands run one at a time with an
isolated `HOME` and no environment file. This is a tooling fallback, not a product
blocker.
