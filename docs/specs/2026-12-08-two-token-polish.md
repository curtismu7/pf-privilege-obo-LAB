# Two-token Mock polish spec

**Status:** agreed (owner requested the three fixes; 2026-12-08 follow-up reproduced the empty 375 px actor viewport)  **Owner:** lab owner

**Follow-up acceptance:** correct the bad initial/clamped mobile viewport with the smallest lab-owned change. At 375×812 and 1600 px, every node must lie inside `.react-flow` on first load, after Simulate, after Reset, and on resize in both directions, measured without first clicking Fit view. Inspect element screenshots and rerun the full gate.

## Goal
Make the Two tokens (actor) Mock diagram readable on desktop and mobile, stop normal unconfigured Mock from presenting a live-check 409 as an error, and replace the obsolete OBO-unproven issue with the verified result. Preserve the merged two-token behavior and controls.

## Acceptance criteria
1. At 1600 px and 375 px, actor node text and all edge labels are legible without changing the viewport; nodes remain draggable, Reset restores positions, and Simulate still walks all three actor outcomes.
2. Mock with no environment file shows a normal sentence explaining that the gateway check is Real-only and never posts `/api/gateway-check` when that older check is unavailable. The shared privilege-check files remain byte-identical.
3. The issues catalog no longer says the `sub = user, act.sub = agent` shape is unproven; its replacement records verification on 2026-11-13 and 2026-12-08, and every issue count remains correct.
4. Fully stubbed tests reproduce each defect before the fix and pass after it; the complete test/build/doctor/security gate passes.
5. A throwaway no-env Docker container passes API and browser checks, with inspected desktop/mobile screenshots and no browser-console errors or horizontal page overflow. Independent review approves the exact committed delta; one non-draft PR is opened and left unmerged.

## Unhappy paths
- The 375 px diagram must not depend on microscopic fit-to-width scaling or introduce page overflow; zoom controls and dragging remain available.
- OBO-only Real configuration must not be treated as legacy gateway-check configuration; no Real or gateway call is used for verification.
- Existing non-actor scenarios and all actor outcomes, including the expected 502 refusal, must remain unchanged.

## Out of scope
Shared/vendored file edits or re-vendoring, captions and all other video files, live tenant calls, tenant configuration, dependency changes, visual redesign beyond diagram readability, and merging the PR.
