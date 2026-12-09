# Console diagram fit / merged-main spec

**Status:** scoped, verification pending · **Owner:** repository owner · **Branch:** `fix/console-diagram-fit` · **PR:** #49 (Tier 2; no merge authorized)

## Goal
Bring current `origin/main` into PR #49 without losing the desktop diagram-fit change or main's original-token secrecy and comparison evidence. Verify the Console and chat at desktop and phone sizes, and diagnose any post-Real-run Reset layout failure using only lab-owned code.

## Acceptance criteria
1. A normal merge of `origin/main` preserves the Console and Show details > Tokens empty markers, token-comparison labels, readable wrapping, and the existing diagram geometry tests.
2. A whole Real response audit contains no original subject-token secret, including Save run and observability. Production secrets appear only where their issued-token evidence is explicitly authorized.
3. Chromium at 1600×1000 and 375×812, light and dark: every rendered graph actor, arrow and caption stays within or in front of its SVG; console comparison content has no horizontal scroll; Chat and Send are present on first load. Record actual node bounds and Send/scroll measurements.
4. After a Real run and Reset at 375×812, Chat and Send return to their initial usable layout. If a lab-owned layout causes the reported 1806 px Send bottom, a regression fails before its fix and passes afterward. If only a vendored component causes it, record `BLOCKED: kit` with the exact boundary and never edit the kit.
5. `dist/index.html` is removed only from #49's generated-build churn; its tracked baseline and main's file remain unchanged unless evidence shows a run-time contract requires it.
6. Focused regressions, full `npm test`, production build, doctor/repo checks, independent exact-diff review and exact-head CI pass. Push normally; never merge.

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
