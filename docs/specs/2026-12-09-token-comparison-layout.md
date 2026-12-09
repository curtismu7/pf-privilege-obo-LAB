# Token comparison layout and Console parity spec

**Status:** draft; baseline browser reproduction complete. **Owner:** curtismu7. **Tier:** 2.

## Goal
Make every server-computed What changed comparison readable without horizontal page/table scrolling, and expose the same comparison below the existing Console New-token card through the lab's existing portal. Preserve original-token secrecy and all Real wiring.

## Acceptance criteria (runnable checks)
1. A browser at 1600x1000 and 375x812, in Light and Dark, shows all What changed table columns and every full Status word. The table and page have `scrollWidth <= clientWidth` / `viewport width`; at phone width each row may stack into labelled claim cells.
2. Console's Token chain area uses the existing lab portal and contains one backend-only New-token card with the same comparison DOM/data as Show details > Tokens. It remains visible when the run is advanced and may scroll vertically within the existing resized panel; there is no horizontal scrolling.
3. Actor has Subject and Actor values; gateway has Subject values; agent retains No new token from the gateway; unavailable comparison retains backend-only claims and a neutral unavailable message; Mock remains labelled simulated.
4. Existing whole-response assertions against all `agent`, `gateway`, `actor` stub Real runs contain no JWT or Bearer credential. Browser DOM contains neither either. Original claims are only the six server-projected values.
5. First load and Reset leave the chat input and Send visible within 1600x1000 and 375x812; the change does not affect initial flow controls.
6. Full tests/pins/build/doctor/repo checks pass. Browser measurements and screenshots at requested sizes/themes, independent exact-diff review and exact-head CI are recorded. PR #50 remains open and unmerged.

## Unhappy paths
- Missing comparison: retain New-token claims and Claim comparison unavailable, not No new token.
- Long claim values and nested `act`: wrap inside cells without hiding Status or expanding the viewport.
- Collapsed Token chain: preserve the existing collapse behavior; no hidden duplicate comparison in Details.
- Empty fresh run and Reset: remove old comparison and keep chat/Send in the first screen.
- Mock: no invented comparison for ordinary scenarios.

## Out of scope
No vendored-kit edits, kit API changes, server/Real behavior changes, new dependencies, live-tenant verification, deployments or merge.

## Protected / must not break
Opaque/malformed token handling, no raw/decoded Real originals, secret/password hiding, network requests, CONTROL outcomes, saved runs, observability, pinned files, Story and first-screen rules.

## Baseline evidence
Chromium reproduced the table crop: the table wrapper measured only 292px client width in Details and 221px in Console, cutting off Actor/New token/Status behind horizontal clipping. A fresh first-screen check put Send at y=1276.86 in the 1600x1000 initial Console, so the existing empty-state workspace does not meet the requested first-screen rule. With no interactive answer available, the smallest compatible scope is to compact the empty/Reset Console and retain its post-run/resizable layout. This is included in criterion 5 and the same browser gate.

## Verification plan
Add failing structural/markup and exact-difference tests first. Use the synthetic production server to exercise all shapes and repeat the no-token response assertions. Measure comparison tables, bounding boxes and scroll widths, screenshot Details/Console in both themes and widths, and check first load and Reset chat/Send. Run the local gate if the Air is unavailable, obtain a static independent review, push only to PR #50 and await CI on that exact head.
