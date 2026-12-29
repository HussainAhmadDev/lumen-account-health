# AI usage log

## Tool used

**Claude (Anthropic)** was used as an AI coding assistant during implementation and refinement of this assessment. It was used to inspect the supplied repository, propose and implement code changes, add tests, improve the UI, and draft supporting documentation.

The developer remained responsible for setting priorities, reviewing the output against the assessment brief, checking behaviour locally, identifying incorrect assumptions, and deciding what to accept or change.

## How Claude was directed

The work was handled in stages rather than accepting one large generated solution:

1. **Repository and brief review** - Claude was asked to inspect the supplied project and start with its README and assessment briefs. The existing project structure, API contract, seed data, and Node.js requirements were treated as constraints.
2. **Core implementation** - Claude was directed to implement the account-health calculations and worklist API, then the React worklist and account-detail pages. It was also asked to add meaningful tests and complete the design and PR-review deliverables.
3. **Business-rule refinement** - Follow-up instructions focused on cases that could materially change account health: chain aggregation, closures, returns, replacement products, dropped products, historical ownership, and revenue threshold boundaries.
4. **UI iteration** - The developer reviewed the running app and gave concrete feedback on layout, colours, responsiveness, filtering, pagination, date selection, account details, loading states, and error recovery. Claude was asked to revise the existing UI rather than replace the application architecture.
5. **Final consistency pass** - Claude was given a targeted checklist covering authorization, chain-versus-branch labelling, independent account-page loading, server-side pagination, documentation consistency, and final verification.

## Main implementation work assisted by Claude

### Backend and business logic

- Implemented the five account-health signals: product coverage, ordering cadence, dropped products, revenue trend, and spending tier.
- Added overall health status and ordered reason codes based on the signal levels.
- Added the individual account-health endpoint and the manager worklist endpoint while preserving the response contract in `shared/src/types.ts`.
- Added chain-level aggregation so a chain's orders and branch menus can contribute to a shared health view, while retaining the requested branch/account identity in the API response.
- Added handling for salon closures, returned quantities and spend, replacement products, unstocked products, and historical menu state.
- Added worklist pagination and optional filtering/search parameters without changing the existing response body shape. Status counts are returned in a response header.
- Added independent account, order, menu, product, and health loading/error handling in the account page so a failure in one section does not necessarily hide the others.

### Frontend

- Built the manager worklist and account-detail experience.
- Iterated on the worklist layout, status indicators, filters, search, date selection, pagination, and responsive behaviour.
- Added clearer distinctions between chain-wide health/recommendations and branch-specific menu/order information.
- Improved account summary, signal presentation, loading states, empty states, errors, and retry actions.
- Reviewed narrow and wide viewport layouts and adjusted the layout where the worklist columns became too compressed.

### Design and review documents

Claude assisted with drafts and revisions of `DESIGN.md`, `REVIEW.md`, `NOTES.md`, and this log. The design document describes a larger production architecture, including health projections, event-driven updates, and the outbox pattern. The PR review records correctness, authorization, money-handling, time-boundary, and performance concerns.

## Important corrections and developer decisions

The developer did not treat generated output as automatically correct. The following points were specifically checked or challenged:

- **Chain coverage and worklist membership:** the initial implementation listed branches separately. After clarification, the worklist now lists each chain once under its head office, while direct account-health requests for branches retain the branch `accountId` and shared head-office `chainId`.
- **Revenue threshold precision:** an exact 10% decline initially fell on the wrong side of a threshold because of floating-point behaviour. Claude was directed to correct the comparison and add a regression test.
- **Historical authorization:** the account page initially handled a historical health request but could fail to load related account details when present-day ownership differed. The route behaviour was reviewed and revised so authorization is based on the assignment active on the requested `asOf` date.
- **Future-date authorization:** a later implementation temporarily clamped future `asOf` values to today's date. The developer checked this against the original brief, which says access follows the caller's book on `asOf`, and rejected the deviation. The final implementation uses the exact requested date, including future dates, consistently across health, worklist, account, menu, and order routes. Regression tests were updated accordingly.
- **Chain closures:** the developer asked for branch closures to be included in chain-level closure calculations, rather than considering only the head office.
- **Quarterly tier clarification:** after submission, Adil confirmed the last complete calendar quarter before `asOf`, net of returns, with Gold at £12,000 and Silver at £6,000. The implementation was updated to follow that answer.
- **Chain and branch presentation:** chain-level health must not be confused with the selected branch's own order history or menu. The UI was updated to label the scope of these sections.
- **Production design:** the developer asked for a non-null health-entity key for standalone salons and for the design to explain one coherent freshness path rather than leaving transactional recalculation and asynchronous outbox processing ambiguous.

## Developer checks and hands-on review

The developer ran the application locally, signed in with a supplied manager token, opened the worklist, located Foundry Hair Studio (account 41), and opened its account page.

The developer also called the health API directly for account 41 using both `asOf=2026-11-30` and `asOf=2026-12-26`, inspected the returned signals, and compared the December 26 API values with the frontend. The visible values matched for coverage, cadence, dropped products, revenue decline, and tier.

The developer reviewed the original brief and checked that `seed.sql`, `shared/src/types.ts`, `BRIEF.md`, and the package lockfile were preserved in the final archive.

## Verification reported for an earlier revision

Claude reported running the following checks on **Node.js 24.24.0** for an earlier revision of the ZIP:

| Check                    | Reported result                    |
| ------------------------ | ---------------------------------- |
| `npm ci`                 | Passed; 0 vulnerabilities reported |
| `npm test`               | 26 passed, 0 failed                |
| `npm run typecheck`      | Passed                             |
| `npm run build -w web`   | Passed                             |
| `npm start`              | Server responded with HTTP 200     |
| Scripted Chromium checks | 46 of 46 passed                    |

The reported browser checks covered sign-in, worklist loading, search, filters, pagination, standalone and chain account pages, historical dates, return navigation, error/retry states, and layout checks at 320, 390, 768, 1024, and 1366 pixels.

These are Claude's reported verification results for that earlier revision. The developer also ran the app and directly exercised the manager, worklist, and account-health flows locally. On the subsequent pre-final revision, the developer reported 30 of 30 server tests passing, a successful workspace typecheck, and a successful web production build. The scripted browser-check harness is not included in the repository.

## Assumptions and remaining limitations

- Tier calculation now uses the last complete calendar quarter before `asOf`, net of returns, with the thresholds confirmed by Adil.
- Coverage, cadence, dropped-product and revenue severity thresholds were initially provisional. Adil subsequently confirmed the exact boundaries; the final implementation and tests use those confirmed values.

## Takeaway

Claude accelerated implementation, test creation, UI iteration, and documentation. The most valuable part of the workflow was iterative review: the developer compared generated behaviour with the supplied brief, exercised the running API and UI, identified edge cases and inconsistencies, and gave Claude focused corrections instead of accepting its first answer.


## Final requirements alignment pass (after Adil's answers)

- Rechecked the implementation against the product-owner answers recorded in `NOTES.md`.
- Added an inclusive 06:00 local-time cutoff for orders on the `asOf` date, using each salon's timezone. Earlier local dates remain included.
- The supplied schema has `placed_at` but no ingestion timestamp, so the exercise uses `placed_at`; this limitation and the production `recorded_at` recommendation are documented.
- Reduced client polling from five minutes to four minutes to leave a small buffer for the five-minute freshness requirement. Health is computed from current database records on each request; this is polling, not push delivery.
- Added tests for the local cutoff across Europe/London and America/New_York.
- Added a root `build` script that delegates to the web production build.
- Kept the paid-bonus ledger as a documented future capability because the provided exercise has no bonus-payment API or persistence model. Later corrections are represented as separate adjustments in the proposed design.
- At this earlier checkpoint, severity thresholds were still awaiting confirmation. Adil subsequently supplied the exact values; see the final update below.

- Verification limitation in this environment: the available runtime is Node 22.16.0 while the repository requires Node 24+, and dependency installation timed out. The new cutoff helper was exercised directly, but the full test suite, typecheck and frontend build were not claimed as passing here. Re-run them under Node 24 after `npm ci`.


## Final update after the second product-owner clarification

- Applied Adil's confirmed coverage (80% / 60%), cadence (1.5x / 2.5x), dropped-product (1-2 / 3+), and revenue (10% / 30%) severity boundaries. Signal classification uses unrounded values; only response values are rounded for display.
- Separated the 07:00 morning view from live health reads. `view=morning` applies an inclusive 06:00 salon-local `placed_at` cutoff; `view=live` is the default and includes orders placed by request time.
- Normalised sale and return line values by order kind, so returns reduce quantity and spend in the local period in which the return was placed.
- Chain tier eligibility now uses the head-office opening date. Chain closure behaviour is documented as an assumption: the chain remains open if any member is open.
- Added tests for threshold boundaries, live versus morning views, exact cutoff precision, separate same-timestamp orders, return timing, head-office opening eligibility, local-time quarter placement, chain-closure intersections, and historical health reflecting later corrections.
- Reduced frontend refresh intervals to four minutes, providing a buffer under the five-minute freshness requirement.


## Final verification after Adil's latest answers

- Applied the confirmed severity thresholds and strict boundary behaviour for coverage, cadence, dropped products, and revenue. Revenue boundaries use integer-pence comparisons so exactly 30% remains Watch rather than being affected by floating-point representation.
- Made the morning cutoff inclusive through exactly 06:00:00 local time, with timestamps after that instant excluded. The cutoff applies only to `view=morning`; `view=live` includes records placed by request time.
- Kept the selected view when navigating from the worklist into an account's health panel. Both account and worklist health refresh every four minutes.
- Normalised return lines by order kind, applying the negative spend and quantity in the local period when the return was placed. Sale-line signs are otherwise preserved.
- Used the head-office opening date for chain tier eligibility and made empty active-chain closure sets safe. The chain-closure assumption remains documented in `NOTES.md`.
- Added regression coverage for the exact 06:00:00 boundary, fractional seconds after the cutoff, strict revenue boundaries, and empty-chain closure handling.
- Ran direct calculation and SQLite repository/service checks successfully in the available Node 22 runtime, and ran TypeScript/TSX syntax transpilation over 38 source files with no syntax diagnostics. The project requires Node 24+, and dependency installation is unavailable in this environment. I attempted `npm test`, `npm run typecheck`, and `npm run build`: the test runner could not load `.ts` files under the available Node 22 runtime, typecheck could not find the `node` and `vite/client` type packages, and Vite was not installed. The complete Fastify suite, semantic typecheck and production build for this latest revision therefore remain to be rerun under Node 24 after `npm ci`.
