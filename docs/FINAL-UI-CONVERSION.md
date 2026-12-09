# Final UI conversion: pf-privilege-obo-LAB

Date: 2026-12-08   Standard: `docs/specs/2026-11-29-final-ui-standard.md` @ `7ef5533a29f9798fa8d3698edda88f6a36294c36`   PR: https://github.com/curtismu7/pf-privilege-obo-LAB/pull/48

Classification: agent run chat · business story no · Story yes · take yes

State at the end: NOT COMPLETE: inherited/shared CSS checks and owner live-Real acceptance remain open. The requested Console-first conversion and explicit two-token evidence are implemented and locally verified; this PR remains unmerged and undeployed.

- [x] 2 Palette and shared packages: pins regenerated without lab-owned kit edits; `npm run test:pins` and byte comparisons against immutable `7ef5533a` pass. Unchanged `agent-run` includes ConsoleViews, its Agent/Evidence/token kits, Evidence and TopMenu. `node scripts/repo-checks.mjs` proves canonical `standalone-ui.css`. Baseline drift inventory: 17/0/5.
- [x] 3 Header: shared ShellBar/TopMenu, one View menu, Mode, Reset, Story, Teaching/Raw Real navigation. Shelf API/compose behavior and the new shared-shell link pass three focused tests and production-browser navigation. The older `check-shelf-link.mjs` heuristic reports SKIP because it searches for literal `<TopMenu>` rather than `<ShellBar>`; not counted as a pass.
- [x] 4 Mode modal with honest Mock/Real lines; selecting Real alone performs no issuance. Focused `real-obo`, `modal-story` and web tests pass; no-tenant browser behavior passes.
- [x] 5 Agent run: shared Console first, Show details opens the same mounted Agent + Evidence run. Every Mock and Real prompt uses the exact existing server route; presets fill and auto-submit once; unknown composer text starts nothing. Details preserves turns, draft, selected hop and reveal state; Reset and Story navigation retain their contracts. Pinned ConsoleViews tests: 75/75 in an external monorepo harness. All 12 Mock scenarios plus all three stubbed-Real shapes have production-browser evidence.
- [x] 6 Story: pinned existing overlay and wording unchanged; Story/exit/Details navigation checked on the rebuilt production UI. `video/take.py`, captions and `video/releases/` are unchanged; no take, recording or video re-release was performed (owner-deferred).
- [x] 7 Ping product names retained in lab-owned new Console copy; no generic actor/product rename or Privilege-object change.
- [x] 8 Airline default: N/A, no business story or vertical pack.
- [x] 9 Take and e2e: N/A by scope, video/take and releases intentionally unmodified. Separate synthetic loopback browser fixtures verified 39 Real/layout/navigation checks, all 12 Mock scenarios, Teaching, Raw Real, Story and Save run; zero page/console errors and zero failed requests.
- [x] 10 README and CLAUDE.md describe Console-first behavior and the explicitly authorized issued-token display. Content pack and shelf metadata are unchanged; the old Real-token wording in this PR is replaced.
- [x] 11 Local functional gates: 147 server + 31 hop-detail + 1,000 ordinary web + 75 pinned Console tests PASS; repository checks, kit pins, doctor (including netguard 7/7), 576-module production build and production audit (0 vulnerabilities) PASS. Canonical standalone UI and historical kit pin checks pass. Production `git diff --check` passes; canonical kits retain pre-existing trailing blank lines and are not hand-edited.
- [x] Browser: 1600 and 375, light and dark, real-shaped long tokens/JSON, refusals, Teaching, Raw Real and Story; all 15 screenshots read. Eight containment measurements pass. Intentional horizontal scrolling is confined to shared Sequence drawings; there is no page overflow.
- [x] Independent exact-diff review: **CLEAN / no P0–P3** on `6e5189a` (`ses_da75923beffeI8tXYzEj22UMza`). Two P2 findings (invented no-response HTTP 500 and Details Ready) and their subsequent P3 (Refused in folded/floating/pop-out Agent presentations) are closed with no new findings. Exact patch SHA-256 `b988499bb2723e6a1dd636f53338aaff6fc7e99f5f2c656b7c509597a996af96`. Static/read-only review; the gate and browser results above are main-session execution, not independent execution.

Final verification after all review fixes: **148 server + 31 hop-detail + 1,010 web + 75 unchanged pinned Console tests PASS**; 576-module build, doctor/netguard, repository, pins, diff, Gitleaks and production audit PASS. Production Chromium: **43 checks, 19 screenshots, 9 geometry checks**, all 12 Mock scenarios and zero console/page/request errors; folded/floating/native pop-out/return-to-page operational-failure labels and a later child-document tag update are neutral. CI `48217713400` **4/4 PASS** on exact code head `6e5189a`.

## Parked

- Steps 2/2f/11: `scripts/check-css.sh` is not green: shared/pinned Console, Evidence, TopMenu and `mode-modal` files trip colour-literal, `prefers-color-scheme` and `!important` checks; five pre-existing lab app-token colours are also reported. No shared CSS is edited locally. The canonical shared kit red/green verification and byte pin tests are the applicable version-pinned integration gate, not a claim that every style checker passes.
- Owner live Real verification and the main demo's `scripts/gw-policy-check.sh lab-obo-pf` remain unrun. All Real browser/API results above are loopback-stubbed; no tenant/gateway calls were made.
- The video re-record is deferred by the owner; its script and released video do not describe the new landing view.
- Existing shelf-health mismatch (`contract` vs expected `demo-health/1` schema/state) is out of scope and unchanged.

## Blocked

- No new lab-owned defect is left intentionally blocked; the final independent exact-diff review is clean. Owner live-Real acceptance and the disclosed shared/baseline CSS limitations remain before merge. Do not merge or deploy from this local verification alone.

## Expected red

- The legacy generic CSS checker findings above remain and are disclosed rather than bypassed. `check-ui-patterns.mjs` reports one advisory `real` page with pre-existing P1/P9/P10/H1/H3/T5/S1/A2/U1/Y1 hits and no enforced failures. `check-shelf-link.mjs` is a SKIP under the new ShellBar integration, with actual Shelf tests supplying the behavior check. The historical `check-pins.sh` reports only the pre-existing `mode-modal` DRIFT; all newly integrated kit pins pass. None of these is represented as a green full-fleet conversion.
