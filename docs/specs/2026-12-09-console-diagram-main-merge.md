# Console diagram fit / merged-main spec

**Status:** `BLOCKED: kit` · **Owner:** repository owner · **Branch:** `fix/console-diagram-fit` · **PR:** #49 (Tier 2; no merge authorized)

## Goal
Bring current `origin/main` into PR #49 without losing the desktop diagram-fit change or main's original-token secrecy and comparison evidence. Verify the Console and chat at desktop and phone sizes, and diagnose any post-Real-run Reset layout failure using only lab-owned code.

## Acceptance criteria
1. A normal merge of `origin/main` preserves the Console and Show details > Tokens empty markers, token-comparison labels, readable wrapping, and the existing diagram geometry tests.
2. A whole Real response audit contains no original subject-token secret, including Save run and observability. Production secrets appear only where their issued-token evidence is explicitly authorized.
3. Chromium at 1600×1000 and 375×812, light and dark: every rendered graph actor, arrow and caption stays within or in front of its SVG; console comparison content has no horizontal scroll; Chat and Send are present on first load. Record actual node bounds and Send/scroll measurements.
4. After a Real run and Reset at 375×812, Chat and Send return to their initial usable layout. If a lab-owned layout causes the reported 1806 px Send bottom, a regression fails before its fix and passes afterward. If only a vendored component causes it, record `BLOCKED: kit` with the exact boundary and never edit the kit.
5. `dist/index.html` is removed only from #49's generated-build churn; its tracked baseline and main's file remain unchanged unless evidence shows a run-time contract requires it.
6. Focused regressions, full `npm test`, production build, doctor/repo checks, independent exact-diff review and exact-head CI pass. Push normally for inspection only if a remaining kit-owned UI defect is recorded as `BLOCKED: kit` in the PR; never merge.

## Unhappy paths
- A concurrent unpublished #49 change is not overwritten: work from the committed head in a separate worktree and re-check the remote head before pushing; no force-push.
- Empty, cleared and rerun states expose no original token; a failed request or Reset does not leak token values into frames or run records.
- The other #49 session's uncommitted first-viewport adapter is out of this merge's scope until its owner commits it; measure the merged committed state rather than assuming those changes are present.

## Out of scope
Vendored-kit modifications, tenant calls during development, deployment or PR merge, unrelated UI revisions, secrets in screenshots/reports.

## Protected / must not break
Mock by default; Real only with complete local settings and owner-authorized loopback fixture. No raw original-token secret in server responses. Pinned UI, trace, story and observability files stay byte-identical.

## Verification plan
Run the repository's server/web/pin suites and whole-response secrecy assertions, plus production Chromium fixtures in both sizes/themes and post-Real Reset. Compare failing regression behavior without a lab fix where feasible. Give an independent reviewer the exact committed diff, not a summary, then push and await four exact-head CI jobs; do not merge.

## Verification record — 2026-12-09
- A normal merge brings main `f7499d1` (including #50's secrecy and comparisons) into PR #49's `f6ea704`. `RealTokenSurface` keeps `AgentConsoleViews`; the Compare render remains intact. `dist/index.html` is byte-identical to main, and all story, run-observability, agent-run, diagram-kit and other pinned hashes pass.
- Desktop initial-mount regression red→green: two rows at `185 + 56 = 241 > 240` (with 22px browser clipping) now at `120 + 56 = 176`. A second red→green regression uses `buildMockEvidence` and separates ordinary Mock's Agent gateway and Privilege gateway. Completed Mock has five unique actor positions, three cross-actor captions (its remaining three evidence steps are self-hops), all inside the canvas at both themes at 1600×1000.
- Synthetic loopback Real fixtures (no tenant): the 104 original checks pass across 1600×1000 and 375×812, both themes, all three desktop Real shapes and phone actor. They assert actor/route containment, comparison widths, Details > Tokens, whole-response JWT secrecy and initial/Reset Chat/Send. Phone Reset is `data-run=empty`, Send bottom 793.61px (both themes), page width 375px; desktop Send bottom 702.08px. The reported 1806px phone Reset failure did not reproduce.
- Completed-run caption checks additionally found desktop `gateway` bottom 565.22px > canvas 558.86px (6.36px) and phone `actor` bottom 160.52px > canvas 140.86px (19.66px), both themes. The kit's own `data-fit=true` is present for both. Desktop agent/actor and phone initial/Reset containment still pass. The active phone canvas has a negative viewport y only because Playwright scrolls the clicked prompt into view; the containment calculation compares its actual on-screen top/bottom.
- **`BLOCKED: kit`**: supplied lab graph coordinates cannot control the kit's collision-avoiding caption positions. Vendored `TopologyView` / `EdgeLabels` place captions, and vendored `fitConsoleRoutes` then fits the viewport. Lab-only row/layout experiments did not reliably contain the captions and were reverted; no vendored or shared file is changed. Criterion 3 is therefore not fully green; do not merge as a complete diagram-fit fix. A shared-kit fix must be made and pinned upstream separately.
- The Air's `air-test` exited 3; the documented local fallback gate (157 server, 31 hop-detail, 3 recorder, 1,019 web and 75 pinned-kit tests, repo checks) passed at source HEAD `8886e445`. Final SHA is the documentation commit below; remote #49 pre-push head must still equal `f6ea70487e852426f543de68ba20b16129e1f1ef`. Build, doctor, pin checks, exact-HEAD review and CI are reported in the PR comment/response. No live-tenant or browser Save-run claim is made; server Save-run/observability secrecy is covered by server tests.
