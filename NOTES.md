# Notes

## Running
Node 24: `npm ci && npm run seed && npm run dev`. Tests: `npm test`. Use `asOf=2026-11-30`.

## Product-owner questions and answers

The owner answered the questions on 2026-12-29. The confirmed rules, including the severity thresholds clarified in the follow-up, are recorded below and implemented in `server/src/health/rules.ts`.

| Area | Product-owner answer |
|---|---|
| Chains | Head office and branches are one account for health. Aggregate all member menus and orders. Each member response keeps its own `accountId` and uses the head office as `chainId`. The head-office assignment owns the chain. Worklist lists the head office once. |
| Tier | Last complete calendar quarter before `asOf`, net of returns. Gold from £12,000; Silver from £6,000; otherwise Bronze. Previous tier is the preceding quarter. For a chain, opening-date eligibility uses the head office opening date. If it opened after that earlier quarter began, previous tier equals current tier. Any tier drop is Watch. |
| Cadence | Median of the last six gaps between distinct order days, minimum one day. Exclude closure days from gaps and days since last order. Multiple orders on one day count once. With fewer than three order days, all cadence fields are null. Up to 1.5x is Healthy; above 1.5x through 2.5x is Watch; above 2.5x is Risk. |
| Coverage | One net purchased unit is enough. Ignore required quantity. Returns reduce purchased quantity. At least 80% is Healthy; at least 60% and below 80% is Watch; below 60% is Risk. |
| Dropped products | One purchase is enough. Compare previous and current 90-day periods, net of returns. Only products Lumen currently sells count. Zero is Healthy; one or two is Watch; three or more is Risk. |
| Revenue | Compare the 90 days through `asOf` with the preceding 90 days, net of returns. Do not adjust for closures. If previous-period net spend is zero or less, trend is null. A decline of exactly 10% is Healthy; above 10% through exactly 30% is Watch; above 30% is Risk. |
| Status and priority | Overall status is the worst single signal. Sort by status (At Risk, Watch, Healthy), tier (Gold, Silver, Bronze), previous 90-day net spend descending, then account ID ascending. |
| Freshness | Health updates within five minutes of an order. The 07:00 view includes data through 06:00 local time. |
| Paid bonuses | A paid bonus never changes. Later corrections are separate adjustment records. |
| Same timestamp | The two orders with identical timestamps are separate genuine orders and both count. For cadence they are one order day. |

## Implementation choices and remaining assumptions

- A replaced product counts as its stocked successor. Products with no stocked successor are ignored for coverage and dropped-product signals.
- Returns are stored as negative quantities and negative spend, and reduce net quantities and spend. They do not count as cadence order days.
- Order dates are converted to each salon member's local time zone before chain-level calculations.
- Chain closures are treated as closed only when every chain member is closed for the same dates. The owner confirmed chain-wide menus and orders, but did not explicitly define how branch closures combine; this remains an implementation assumption. The rationale is that a chain is still operational if any location can trade and place orders, so one open branch prevents the chain from being treated as closed.
- Access on every account route follows the head-office assignment for a chain. The worklist represents each chain once, by its head office.
- With `asOf`, menu and order routes return nothing newer than that date. Without it, the date defaults to today in London.
- Optional additions that leave response bodies unchanged: `status` and `q` on the worklist, per-status counts in an `x-status-counts` header, and `ids` on `/api/accounts`.
- Salons not yet open on `asOf` are left off the worklist.

## Known limits / next
- Health is computed on read in this assessment implementation. The frontend refreshes worklist and account health every four minutes, leaving a buffer under the five-minute freshness requirement; see DESIGN.md for the production precomputation design.
- The worklist still computes health for the whole manager book on each request; only the response and names are paged. See DESIGN.md for production precomputation.
- No automated web tests in the repository; browser checks were run by script outside it.

## Product-owner answers (owner)

1. **Chains:** Head office and branches are one account for health. Aggregate all menus and orders; each member's health response keeps its own `accountId` and the head-office `chainId`. The head-office manager owns the chain. The worklist shows only the head office.
2. **Tier:** Use the last complete calendar quarter before `asOf`, net of returns. Gold starts at £12,000, Silver at £6,000, otherwise Bronze. Compare with the preceding quarter. For a chain, use the head office opening date for eligibility. If it opened after that earlier quarter began, previous tier equals current tier. Any tier drop is `watch`.
3. **Cadence:** Median of the last six gaps between distinct order days, minimum one day. Exclude closure days from gaps and days since last order. Multiple orders on one day count as one order day. Fewer than three order days means every cadence field is `null`.
4. **Coverage:** One net purchased unit is enough; ignore required quantities. At least 80% is healthy; at least 60% and below 80% is watch; below 60% is risk.
5. **Dropped products:** One purchase is enough. Compare previous and current 90-day periods, net of returns, and only include products Lumen currently sells. Zero is healthy; one or two is watch; three or more is risk.
6. **Revenue:** Compare the 90 days through `asOf` with the preceding 90 days, net of returns. Do not adjust for closures. If the previous period is zero or negative, trend is `null`. A decline of exactly 10% is healthy; above 10% through exactly 30% is watch; above 30% is risk.
7. **Status and worklist:** Overall status is the worst individual signal. Sort by status, then Gold/Silver/Bronze, then highest previous-90-day net spend, then lowest account ID.
8. **Freshness:** Health should update within five minutes of an order. The 07:00 view includes data up to 06:00 local time. Paid bonuses never change after payment; later corrections are separate adjustments.
9. **Same timestamp:** The two same-timestamp sales are separate genuine orders and both count. For cadence they are one order day.
10. **Returns and historical corrections:** A return reduces the period in which the return occurs, not the original sale period. Historical health is recalculated from the latest corrected data; a later correction to an earlier order can therefore change a historical health result.

## Remaining assumptions / scope

- The supplied SQLite schema stores `placed_at` but not an ingestion/receipt timestamp. The 06:00 cutoff therefore uses local `placed_at`. Production should add `recorded_at` if the intended cutoff is based on when Lumen received the order, particularly for late-arriving imports.
- Historical health is recalculated from the latest stored order data, but the supplied SQLite schema does not retain an order-revision history, so earlier versions of corrected records cannot be reconstructed.
- Bonus payment and adjustment records are a future finance capability, not part of the supplied account-health API. `DESIGN.md` describes an append-only ledger design; no unrelated bonus subsystem was added to this exercise.

