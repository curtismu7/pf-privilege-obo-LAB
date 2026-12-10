# Two-tokens Console and claim-comparison follow-up spec

**Status:** verified locally; publication pending · **Owner:** curtismu7 · **Tier 2** · **PR:** #49, never merge

## Goal
Correct the live-checked misleading `sub` comparison on `fix/console-diagram-fit` and re-vendor the merged Agent Run full-height Console sizing. Preserve original-token secrecy and all existing workflows. Owner direction on 2026-12-10 supersedes the earlier geometry scope: record the Real Two tokens diagram as a known defect for AI-DEMO-Standalone #1279; do not pursue lab-side geometry work or import that separate standard here.

## Acceptance criteria (each one a runnable check)
1. A server regression uses identical subject and backend `sub` plus a different actor `sub`: `sub` is `Unchanged` and its incoming value is the subject's; `client_id` still compares the actor; a gateway-added nested `act` is reported as `Added` with actor provenance. Prove the new regression fails against unmodified `13d0717` before correcting the comparison.
2. `web/src/agent-run/` is byte-identical to AI-DEMO-Standalone merged PR #1247 (`6d0e6a77`), including its manifest and tests. Canonical `useFillHeight` drives the four Console columns to the viewport bottom; no lab CSS recreates active-run height or panel sizing. Other pinned kits stay at `c158c981`.
3. Leave `web/src/consoleDiagram.js`, route handles, detours and vendored fitting unchanged. PR #49 describes the settled Two tokens CONTROL route/label and legend overlap as a known defect to be corrected by the new shared diagram standard in #1279.
4. Full server/web/kit gates, build, pins and doctor pass. Exact committed diff receives independent review, a normal push updates #49, and exact-head CI is verified. No rebase, force-push or merge.

## Unhappy paths (each needs a check too)
- Fresh Two tokens, Agent-side, Reset and Console → Details → Console must not replay a run or retain stale dimensions.
- Unknown/bare original claims remain unavailable rather than becoming a guessed comparison.
- No issued subject, actor or access token, decode or made-up credential enters the browser, screenshots, test output or committed records.
- The current canonical fitting may change supplied-graph presentation; disclose the known diagram defect instead of masking it with lab or vendored-kit edits.

## Out of scope
Two tokens route/label/legend geometry fixes and the #1279 diagram-standard re-vendor; phone verification (owner's standing skip); live tenant/gateway calls, deployment, credentials, submodule pins, unrelated kit or lab changes, merging PR #49.

## Protected
Mock/Real workflows, original-token secrecy, Console and Details What changed, Raw Real frames, story/header controls, pinned files outside this requested Agent Run re-vendor, canonical manifests, visitor resizing and existing lab graph geometry.

## Verification plan
Add the claim regression and verify it fails without the fix; minimally correct claim provenance; re-vendor only shared/agent-run from `6d0e6a77` and update only its pin wiring; run focused and complete checks, production 1600×1000 light/dark browser verification, exact-diff review, normal push and exact-head CI. Record the known diagram defect in PR #49 and update both UI trackers without claiming live tenant validation.
