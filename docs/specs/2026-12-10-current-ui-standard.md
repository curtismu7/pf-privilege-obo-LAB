# pf-privilege-obo current UI standard spec

**Status:** scoped · **Owner:** curtismu7 · **Tier 2** · **PR:** #49, never merge

## Goal
Bring the one open Console branch up to AI-DEMO-Standalone `c158c981` while retaining main's original-token secrecy, comparison evidence and Real/Mock workflows. Only desktop 1600×1000 is verified this pass; phone work is skipped on the owner's 2026-12-10 word.

## Acceptance criteria
0. `check-agent-standard 26.elkjs` is `BLOCKED: owner`: canonical checker only reads `web/package.json`, but this single-package app already pins elkjs 0.12.2 at its root. Do not create a divergent duplicate manifest or edit the checker.
1. A normal merge leaves lab main `f7499d1` an ancestor of the final PR head; never rebase or force-push.
2. `agent-run`, `evidence`, `diagram-kit` (+ subkits), `hop-detail`, `top-menu`, `story` and every companion they import match canonical main byte for byte, including their manifests. No vendored edits.
3. `check-agent-standard.mjs --enforce --lab <worktree>` reports 24/25/27/28 PASS and records the criterion-0 `26.elkjs` blocker with no other 26 FAIL. The supported scoped UI-patterns invocation is run for both lab pages and all findings disclosed; its pre-existing findings are not represented as PASS or broadened into an unrelated Story rewrite.
4. Production Chromium 1600×1000 in light and dark: title lead is above all four steps and the collapsed API guide; diagram actors/routes/captions are contained; the whole composer and Send are visible in initial and post-run Reset states; comparisons have no horizontal overflow; Show details > Tokens retains redacted claims and What changed.
5. Whole API/response/run-record/DOM fixtures expose no subject, actor or access token or Bearer value. Server Save-run and observability secrecy assertions remain green. PR body removes raw issued-token claims and states that phone was skipped on the owner's word.
6. Remove committed `dist/` only when proven build output. Full Air gate passes unless `air-test` exits 3 (then one local command at a time). Independent exact-diff review and exact-head CI follow; never merge.

## Unhappy paths
- Empty, Reset-after-run, refused and repeated runs keep secrecy and do not rerun a Real turn.
- A changed remote head stops the push; no overwrites.
- A kit-owned failure is `BLOCKED: kit` with exact evidence, never a local kit patch.
- Existing phone behavior and its passing unit tests stay unchanged even though no phone check runs.
- Independent review disclosed two canonical compact-canvas fitting limitations for a separate kit correction: supplied graphs around 901–1104px can run out of minimum-zoom fitting room, and supplied-fit acceptance does not reject actor/caption overlap. No pinned kit patch is made here; desktop-only evidence must not be represented as compact/tablet clearance.

## Out of scope
Phone measurements/fixes/screenshots/Reset, deployment, live tenant/door calls, credentials, meta pins, unrelated UI revisions, unmerged kit sources.

## Protected
Mock default; Real only through synthetic loopback fixtures; What changed on Console and Show details; token redaction; same mounted agent/draft/run; all pinned code byte-identical.

## Verification plan
Save failing-first standard/adapter/geometry results, byte-compare every vendored source, run full server/web/kit/repo/pin/build/doctor checks and the browser matrix using stubs only. Review the exact committed diff read-only, update locked sweep and loose UI trackers, push normally and await all exact-head CI jobs.
