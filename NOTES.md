# Notes

## Running
Node 24 or newer: `npm ci && npm run seed && npm run dev`. Checks: `npm test`, `npm run typecheck`, and `npm run build`. Use `asOf=2026-11-30` to inspect the supplied data.

## Product-owner questions and answers

Adil's clarifications are the source of truth for the following behaviour.

| Area | Confirmed behaviour |
|---|---|
| Chains | The head office and its branches are one health account. Aggregate all member menus and orders. Each member response retains its own `accountId` and uses the head-office ID as `chainId`. The head-office manager owns the chain. The worklist shows the head office once. |
| Tier | Use the last complete calendar quarter before `asOf`, net of returns. Gold starts at £12,000, Silver at £6,000, otherwise Bronze. Previous tier comes from the preceding quarter. If the head office opened after that earlier quarter began, previous tier equals current tier. A tier drop is Watch. Quarter boundaries use each salon's local timezone; the full local day on 31 March belongs to Q1. |
| Cadence | Median of the last six gaps between distinct order days, with a minimum one-day gap. Exclude closure days from gaps and days since the last order. Multiple orders on one day count as one order day. Fewer than three order days means every cadence field is null. Lateness ratio: up to 1.5 is OK, above 1.5 through 2.5 is Watch, above 2.5 is Risk. |
| Coverage | One net purchased unit is enough; ignore required quantity. At least 80% is OK, at least 60% but below 80% is Watch, below 60% is Risk. Compare the unrounded ratio. |
| Dropped products | One purchase is enough. Compare the previous and current 90-day periods, net of returns, and only count products Lumen currently sells. Zero is OK, one or two is Watch, three or more is Risk. |
| Revenue | Compare the 90 days through `asOf` with the preceding 90 days, net of returns. A return reduces the period in which the return happens. Do not adjust for closures. If previous-period net spend is zero or less, trend is null. A fall up to 10% is OK; more than 10% through 30% is Watch; more than 30% is Risk. Compare unrounded values and round only for display. |
| Status and priority | Overall status is the worst individual signal. Sort by status (At Risk, Watch, Healthy), tier (Gold, Silver, Bronze), previous-90-day net spend descending, then account ID ascending. |
| Freshness and morning view | Health updates within five minutes of an order. The explicit `view=morning` mode includes orders placed through exactly 06:00:00 inclusive in each salon's local time. The default `view=live` mode has no 06:00 cutoff and includes orders placed by request time. The cutoff uses `placed_at`, not receipt time. |
| Historical corrections | Health uses the latest available data, so a historical `asOf` result reflects later corrections to records. |
| Paid bonuses | A paid bonus never changes. Later corrections are separate, append-only adjustments linked to the original payment. |
| Same timestamp | The two orders with identical timestamps are separate genuine orders and both count for spend and quantities. They count as one order day for cadence. |

## Implementation assumptions

- **Chain closures:** A chain is closed only when every member is closed on the same day. If at least one branch or the head office is open, the chain is treated as open. This follows the chain-as-one-account model: one operating location means the overall commercial account can still trade. The supplied data has no conflicting branch-closure example, so this is an explicit assumption, not a separately confirmed rule.
- A replaced product counts as its currently stocked successor. Products with no stocked successor are ignored for coverage and dropped-product signals.
- Order timestamps are converted to each member salon's local calendar date before periods and cadence are calculated. This also places returns in the local calendar period in which the return was placed.
- The SQLite schema stores `placed_at` but has no receipt/ingestion timestamp. Adil explicitly chose placement time for the 06:00 cutoff. A production system may still store `recorded_at` for import-latency monitoring and audit, but it must not replace `placed_at` for this rule.
- The morning cutoff is an explicit view mode (`?view=morning`) for the 07:00 view. The exact cutoff instant is 06:00:00 local time; later seconds or fractional seconds are excluded. The worklist exposes Live and 07:00 morning modes; Live is the default so 09:00 orders can appear by 09:05. The web app polls every four minutes. The selected view is retained when opening an account so the detail health panel uses the same live or morning rule as the worklist.
- Historical health is recalculated from the latest records. The supplied schema does not keep a full version history of every corrected order; the production design should retain correction/audit events if the business later needs to explain what was known at a past point in time.
- The paid-bonus ledger is a design deliverable, not an implemented feature of this account-health exercise. It should be append-only: immutable paid payment, immutable input snapshot and rules version, and separate adjustment entries. Recovery or future deductions remain Finance policy.
- `status` and `q` worklist filters, `x-status-counts`, and `ids` on `/api/accounts` are additive conveniences; the required response bodies and shared contract remain unchanged.

## Known scope limits

- Health is computed on read in this SQLite assessment app. The frontend polls every four minutes; this meets the five-minute UI freshness target when the order is already committed to the database and the page is open. Production should recompute the affected health entity on order commit and retain polling as a fallback.
- The worklist computes health for the manager's full book before filtering and paging. `DESIGN.md` describes precomputed health snapshots for production scale.
- The morning view is available through `view=morning`; this small assessment app does not include an external scheduler that automatically calls it at 07:00. Production scheduling should trigger it in the relevant local timezone.
- No automated browser test suite is included in the repository.
