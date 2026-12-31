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
- **Quarterly tier clarification:** after submission, the owner confirmed the last complete calendar quarter before `asOf`, net of returns, with Gold at £12,000 and Silver at £6,000. The implementation was updated to follow that answer.
- **Chain and branch presentation:** chain-level health must not be confused with the selected branch's own order history or menu. The UI was updated to label the scope of these sections.
- **Production design:** the developer asked for a non-null health-entity key for standalone salons and for the design to explain one coherent freshness path rather than leaving transactional recalculation and asynchronous outbox processing ambiguous.

## Developer checks and hands-on review

The developer ran the application locally, signed in with a supplied manager token, opened the worklist, located Foundry Hair Studio (account 41), and opened its account page.

The developer also called the health API directly for account 41 using both `asOf=2026-11-30` and `asOf=2026-12-26`, inspected the returned signals, and compared the December 26 API values with the frontend. The visible values matched for coverage, cadence, dropped products, revenue decline, and tier.

The developer reviewed the original brief and checked that `seed.sql`, `shared/src/types.ts`, `BRIEF.md`, and the package lockfile were preserved in the final archive.

## Verification reported by Claude

Claude reported running the final checks on **Node.js 24.24.0** and on a fresh extraction of the final ZIP:

| Check                    | Reported result                    |
| ------------------------ | ---------------------------------- |
| `npm ci`                 | Passed; 0 vulnerabilities reported |
| `npm test`               | 26 passed, 0 failed                |
| `npm run typecheck`      | Passed                             |
| `npm run build -w web`   | Passed                             |
| `npm start`              | Server responded with HTTP 200     |
| Scripted Chromium checks | 46 of 46 passed                    |

The reported browser checks covered sign-in, worklist loading, search, filters, pagination, standalone and chain account pages, historical dates, return navigation, error/retry states, and layout checks at 320, 390, 768, 1024, and 1366 pixels.

These are Claude's reported verification results for the earlier implementation, before the post-answer threshold and chain-opening-date regression tests below were added. The developer also ran the app and directly exercised the manager, worklist, and account-health flows locally. The scripted browser-check harness is not included in the repository.

## Product-owner-confirmed rules

- Tier calculation uses the last complete calendar quarter before `asOf`, net of returns, with Gold at £12,000 and Silver at £6,000. For chains, the head office opening date controls previous-quarter eligibility.
- The owner confirmed all health severity thresholds: coverage (80% Healthy, 60% to below 80% Watch, below 60% Risk); cadence (up to 1.5x Healthy, above 1.5x through 2.5x Watch, above 2.5x Risk); dropped products (zero Healthy, one or two Watch, three or more Risk); revenue decline (exactly 10% Healthy, above 10% through exactly 30% Watch, above 30% Risk).

## Takeaway

Claude accelerated implementation, test creation, UI iteration, and documentation. The most valuable part of the workflow was iterative review: the developer compared generated behaviour with the supplied brief, exercised the running API and UI, identified edge cases and inconsistencies, and gave Claude focused corrections instead of accepting its first answer.


## Final requirements alignment pass (after the owner's answers)

- Rechecked the implementation against the product-owner answers recorded in `NOTES.md`.
- Added an inclusive 06:00 local-time cutoff for orders on the `asOf` date, using each salon's timezone. Earlier local dates remain included.
- The supplied schema has `placed_at` but no ingestion timestamp, so the exercise uses `placed_at`; this limitation and the production `recorded_at` recommendation are documented.
- Reduced client polling from five minutes to four minutes to leave a small buffer for the five-minute freshness requirement. Health is computed from current database records on each request; this is polling, not push delivery.
- Added tests for the local cutoff across Europe/London and America/New_York.
- Added a root `build` script that delegates to the web production build.
- Kept the paid-bonus ledger as a documented future capability because the provided exercise has no bonus-payment API or persistence model. Later corrections are represented as separate adjustments in the proposed design.
- A post-answer audit found that the code and notes still contained the earlier provisional thresholds. The values and comparison boundaries were corrected to match the owner's answers, and focused regression tests were added. The same audit corrected chain tier eligibility to use the head office opening date rather than the earliest opening date of any branch.

- Verification note for the earlier final pass: that environment had Node 22.16.0 while the repository requires Node 24+, so the full test suite, typecheck and frontend build were not claimed as passing in that pass. The latest corrective verification is recorded separately below.


## Post-answer business-rule correction

A careful comparison of the latest source archive with the owner's answers found that several rules had been recorded in `NOTES.md` but the original implementation still used provisional values. The following corrections were made:

- Coverage Watch now starts at 60%, with 80% remaining the Healthy boundary.
- Cadence Risk now starts strictly above 2.5x; exactly 2.5x remains Watch.
- Revenue boundaries are compared using integer pence cross-multiplication rather than floating-point percentage comparisons: exactly 10% remains Healthy, above 10% through exactly 30% is Watch, and above 30% is Risk.
- Chain previous-tier eligibility now uses the head office opening date, even when a branch opened earlier.
- Tests now cover each confirmed threshold boundary and the head-office opening-date rule.
- `NOTES.md` and this log were corrected so they no longer describe owner-confirmed thresholds as assumptions.

## Latest corrective verification

A focused runtime verification passed for coverage, cadence, revenue, dropped-product, and chain head-office opening-date behaviour. Syntax checks passed for the modified TypeScript files, and `tsc -p shared/tsconfig.json` passed. The full project verification could not be completed here: only Node.js 22.16.0 is installed while this repository requires Node.js 24 or newer, and `npm ci` did not complete before the environment timeout. Running the full test command under the available Node version therefore failed before test execution because dependencies were incomplete. Do not treat the earlier 26-test report as verification of the corrected archive; rerun `npm ci`, `npm test`, `npm run typecheck`, and `npm run build` under Node.js 24+.
