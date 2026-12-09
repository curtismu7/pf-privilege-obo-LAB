# PingFederate OBO Agent + Evidence phase 1 spec

**Status:** verified phase-1 implementation; Console and live-token requirements are superseded by `2026-12-08-console-and-two-token-evidence.md`; live Real verification remains owner-run. **Owner:** curtismu7. **Tier:** 2.

## Goal
Move the PingFederate → Privilege OBO demo to the shared Agent case beside the shared five-view Evidence column. A deterministic prompt selects the exact existing flow, in Mock or Real, without a model or new credential.

## Acceptance criteria
1. Agent + Evidence is the landing tab. It vendors the shared kits byte for byte from AI-DEMO-Standalone `1f25513c1e10b7a0c77e18b902f423e9376ff082`; Sequence opens first, all five views and the off-by-default Run record are present.
2. Every existing Mock scenario, including the two-token group and its three outcomes, is reachable from the one All prompts chooser. Unrecognized text results in a clarifying turn and no request; there is no model.
3. Agent-side Pass Agent Token, Gateway OBO, and Two tokens (`X-Actor-Token`) use the existing server endpoints. The agent's own reply identifies the selected flow and result.
4. Every flow exposes refused controls: made-up agent token 401 and garbage actor 502. Refusal is a result, not a UI failure. The garbage-actor stub uses exactly `text/plain; charset=utf-8` and `backend token exchange failed\n`.
5. Sequence, Movie reel, Topology, Tokens and Flow show actual recorded hops for sign-in, exchange, actor grant where present, gateway and backend. Mock preserves its labeled token behavior; Real keeps its existing tokens and inferred gateway checks. No invented logs or checks.
6. The opening lesson, Steps, Issues, supporting run panels and talk track remain reachable on other tabs. Story operates on the new landing view with Start over integration. `video/take.py` and `video/releases/` are unchanged.
7. Start over clears local turns/evidence and creates a fresh server run; it also clears Teaching or raw Real results when the Agent has no turns, including a delayed response. A mobile menu Reset performs this same reset once. Reload only restores a completed result, never triggers Real. Mode change clears the previous run.
8. Diagram nodes are measured inside their panels at 1600 and 375 after a run and viewport resize, in light and dark.

## Unhappy paths
- Unknown prompt: no network request; a concise deterministic question.
- Repeated submission: while a run is working, the composer prevents another run.
- Refusal: evidence stops at the actual refused hop and preserves the refusal status; actor garbage never calls `whoami`.
- Missing Real settings: current server 409 remains; no fallback run.
- Unavailable Real upstream: current structured failure mapping remains; no mock replacement.
- Empty evidence: shared Evidence starter only.
- Mobile/resizing: no empty or overflowing diagram, no page sideways scroll.

## Out of scope
ConsoleViews, ConsumerViews or an Agent + Decision four-column console; models, API keys, `.env` additions; Privilege/PingFederate object changes; a release video recording; taking or editing draft kit branches #1166/#1168; merging.

## Protected / must not break
Existing `oboReal.js` calls and `PFO_*` settings; Real gateway checks remain inferred; raw-token conventions and secrets redaction; Story vocabulary; observability, GatewayTrace and netguard.

## Verification plan
Commit failing lab mapping/UI tests before implementation. Run all tests, build, doctor, pins and sweep checks; build and start an isolated no-env Mock Docker image; use Chromium at desktop/mobile in light/dark; measure diagram geometry; run Story tools. Get an opencode independent review of the saved exact diff. The owner later runs `gw-policy-check.sh lab-obo-pf` and the live Real prompt checklist. Never merge or deploy.

**Known planned re-vendor:** agent-run after #1166 and evidence after #1168. Until #1166, the current-main prompt chooser may send immediately instead of filling the composer; the lab does not copy the draft implementation.
