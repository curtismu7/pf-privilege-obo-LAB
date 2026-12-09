# Console request-flow fit spec

**Status:** verified candidate; independent review and PR pending  **Owner:** repository owner

## Goal
Make the actual run's request flow occupy its desktop section at a readable scale, without changing the shared kits or any run evidence. Preserve the existing compact phone layout.

## Failing reproduction and acceptance criteria
1. Exact merged-main production asset `index-BVJ2Gy_s.js`, Real agent fixture at 1600×1100: actors, arrows and labels cover 57.6% of canvas width and 40.4% of height. The corrected candidate must materially improve the same measurement on all three Real shapes and keep boxes/routes within the canvas.
2. At a 305 px phone canvas, retain the shared compact two-column graph. Its Real gateway/actor geometry and all full captions must stay the same as merged main.
3. A live viewport resize down through 900 px and back to 1600 px must apply the appropriate compact or lab-wide layout; stale positions from either layout must not win.
4. Resizing a diagram must not replace the run, replay it, change revealed hops or tokens, or clear conversation/Details state. Reset positions still resets the current diagram.
5. All 12 Mock scenarios and all three Real fixtures render their actual actors and edges, including refusals and unknown actors, in light/dark desktop and phone contexts with no browser errors or body overflow.
6. Pinned `agent-run`, Evidence, diagram-kit and token-viewer files remain byte-identical. The configured kit-pin checks pass.

## Unhappy paths
- No run: do not supply a graph or invent an actor.
- Compact canvas: do not supply wide coordinates; use the shared compact placement.
- Resize: only the topology renderer is remounted (the lab Console adapter appends `topologyLayoutKey` to `TopologyView`'s key). The logical `run.runKey`, Console disclosures, Details, reveal and tokens remain mounted and unchanged. A regression test restores the adapter to its pinned source except for imports and this key handoff.
- Expanded passport: it remains readable and contained; Reset returns to the current layout.
- Unknown actor: allocate a distinct coordinate; no dictionary miss may overlap it with another actor.

## Out of scope
- No shared-kit edits, pinning changes, live Real execution, gateway/tenant changes, deployment, submodule update, video, credential or dependency work.
- No merging before owner authorization. Owner-only live Real and `gw-policy-check.sh lab-obo-pf` remain outstanding.

## Protected / must not break
The one-run Agent + Evidence/Details state, conversation/reveal, Three Actor flows, Story navigation, raw Real frames, token refusal evidence and redaction, neutral operational errors, all 12 Mock scenarios, and credentials secrecy.

## Verification plan
- Fresh verification: 148 server + 31 hop-detail tests, 1,012 web tests, 75 pinned-kit tests, repo checks, `npm run test:pins`, `npm run doctor`, `npm run build` (local only: Air SSH timed out).
- Final measured Real desktop coverage: agent/gateway 86.9% width × 89.4% height; actor 79.9% width × 89.4% height. Phone gateway/actor reached 89.5% width and 84.6/88.7% height, restoring the original compact layout rather than the rejected intermediate 7 px layout.
- Production Chromium: exact baseline asset compared with candidate; Real shapes in light/dark at desktop/phone; existing 43-check browser harness; all 12 Mock scenarios in 48 viewport/theme runs; responsive transitions and passport/Reset checks.
- Commit only the focused source, regression, spec and generated HTML reference; open a PR but do not merge. Review the exact diff independently and check exact-head CI.
