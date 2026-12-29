# Account health at Lumen's real size

## Numbers this depends on
The seed has 45 salons, 1,265 orders and about 10,500 lines in a year: roughly 30 orders a salon a year, 8 lines an order. **Assumed** (not given): 20,000 salons, 200 managers, so about 600,000 orders and 5 million lines a year, a few orders a second at peak, and about 100 salons per book.

## Computing and freshness
Adil clarified that health must update within five minutes of an order, and the 07:00 view must include all data up to 06:00 local time. The current API computes health on read, and the web UI refreshes the worklist and account health every four minutes. At 20,000 salons I would **precompute, and refresh on change**:

A **health entity** is what one health result describes: a chain (identified by its head office) or a standalone salon. `health_entity_id = coalesce(parent_id, id)`, so it is never null.

There are two write paths, and each change takes exactly one of them:

```
order / return / correction entered one at a time
   one transaction: lock entity -> write order + rollup -> recompute -> upsert account_health_current -> commit

menu / closure / bulk order import
   one transaction: write base tables (+ rollup) + outbox row -> commit
   later:           outbox worker -> recompute entity -> upsert account_health_current

nightly, per time zone:  recompute every entity into account_health_current
07:00 local view:         include orders through 06:00 local time
API list:                reads account_health_current
```

- **Order freshness in this exercise:** live health requests calculate from database rows placed up to the request time. The worklist and account page poll every four minutes, leaving a small buffer under Adil's five-minute requirement. There is no health cache to invalidate in this SQLite exercise. In production, synchronously recompute the affected entity when an order or return commits, then retain polling as a fallback; event-driven push can reduce perceived delay further. A per-entity advisory lock stops concurrent writes overwriting each other's health snapshots.
- **The outbox worker** handles only the second path, where a few seconds' delay is acceptable. It recomputes whole entities, so retries are safe. Alert on the age of the oldest row.
- **Morning cutoff in this exercise:** the explicit `view=morning` mode includes orders on earlier local dates and orders on the `asOf` date placed at or before exactly 06:00:00 in each salon's timezone. The 06:00:00 boundary is inclusive; later seconds and fractional seconds are excluded. Adil confirmed that `placed_at` is authoritative: an order placed at 05:55 and received at 06:10 belongs in the 07:00 view. Normal API requests use live mode without the 06:00 cutoff, so a 09:00 order appears by the next four-minute poll. The supplied schema only has `placed_at`; a production ingestion pipeline can add `recorded_at` for audit/latency monitoring, but must use `placed_at` for this business rule.
- **Nightly refresh:** windows move and salons become late without any event.
- Assignment changes need no recompute: they change who may see a result, not the result.
- **Account page:** compute on read (one chain is cheap), so the page "in the salon" is never stale. The list reads the table.
- "An hour ago" also depends on how quickly orders reach us. If they arrive in batches, this design cannot fix that; I would ask.

## Data model
- Add `local_date` to `sales_order`, set on insert from the salon's time zone. Index `(salon_id, local_date) INCLUDE (kind)`; `order_line (order_id) INCLUDE (product_id, qty, unit_price_pence)`.
- `salon_day_product(health_entity_id, local_date, product_id, net_qty, net_pence)`: a rollup updated with each order, so health reads a few hundred rows, not all history.
- `account_health_current(health_entity_id bigint PRIMARY KEY, chain_id bigint NULL, status, rank_key, payload jsonb, rules_version, computed_at)`. `chain_id` is metadata and is null for a standalone salon.
- `assignment` with a `daterange` and an exclusion constraint so a salon never has two holders; index `(manager_id, period)`.
- Worklist: join the manager's assigned salons to current health on `health_entity_id`, order by `rank_key`, use keyset pagination. About 100 rows per manager needs no cache.
- A past `asOf` is computed on demand from the latest records, including later corrections to earlier orders. It is not a point-in-time reconstruction of what the manager knew then. If the business later needs that audit view, retain order versions/correction events and daily snapshots, partitioned by month.

## Corrections after the fact
Never edit an order silently: record a reversing or return line, or a new version with `recorded_at`. A correction updates the rollup for the **original** date and follows the same two paths: a single correction recomputes in its own transaction, a bulk one goes through the outbox. The worker recomputes from the rollup and never adds deltas. A nightly reconciliation compares rollup with base tables.

## The two notes
They conflict only if one number serves both, so they do not share a store.

- **Priya (live, fast on poor signal):** refresh with the order; a small list response (summary fields, 20 rows, gzip, ETag); the phone shows the last list with its time while refreshing.
- **Tom (frozen once paid):** the manager's quarterly bonus is a separate, append-only ledger. A paid bonus record stores manager, quarter, amount, payment time, input snapshot and rules version, with a unique `(manager_id, quarter)` key. Keep a per-salon breakdown for the salons assigned to that manager on each quarter's final day. After payment, no update or delete is allowed (restricted database permissions plus a trigger). A later correction changes current health, not the paid bonus; record any financial adjustment as a separate append-only record linked to the original payment. Any recovery or deduction is a separate finance policy. Quarter boundaries and the assignment check use each salon's local calendar.

## Order of work
1. PostgreSQL schema, `local_date`, indexes; measure compute-on-read. It may carry us further than expected.
2. `account_health_current` with the in-transaction order refresh, then the outbox worker and nightly job.
3. Bonus ledger, before the first payment run.
4. Later: rollup (when history makes recompute slow), offline support, snapshots and trends, per-segment thresholds.

Left out on purpose: a streaming platform, separate analytics database and caching layer. A few writes a second does not justify them.

## Open questions
Real salon and manager counts? How are corrections represented and audited in the production order system? How are the morning view and precomputed health snapshots scheduled across local time zones?
