# Account health at Lumen's real size

## Numbers this depends on
The seed has 45 salons, 1,265 orders and about 10,500 lines in a year: roughly 30 orders a salon a year, 8 lines an order. **Assumed** (not given): 20,000 salons, 200 managers, so about 600,000 orders and 5 million lines a year, a few orders a second at peak, and about 100 salons per book.

## Computing and freshness
Priya needs a new order visible at once. Today's code computes on read, which is exact but re-reads each salon's history, and the lead's list computes every salon. At 20,000 salons I would **precompute, and refresh on change**:

A **health entity** is what one health result describes: a chain (identified by its head office) or a standalone salon. `health_entity_id = coalesce(parent_id, id)`, so it is never null.

There are two write paths, and each change takes exactly one of them:

```
order / return / correction entered one at a time
   one transaction: lock entity -> write order + rollup -> recompute -> upsert account_health_current -> commit

menu / closure / bulk order import
   one transaction: write base tables (+ rollup) + outbox row -> commit
   later:           outbox worker -> recompute entity -> upsert account_health_current

nightly, per time zone:  recompute every entity into account_health_current
API list:                reads account_health_current
```

- **Immediate freshness comes only from the first path.** The recompute is synchronous, so once an order commits, the list already reflects it. No outbox row is written and the worker is not involved. This adds write latency (to be measured); a per-entity advisory lock stops two orders overwriting each other.
- **The outbox worker** handles only the second path, where a few seconds' delay is acceptable. It recomputes whole entities, so retries are safe. Alert on the age of the oldest row.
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
- A past `asOf` is computed on demand; if it must show what a manager saw then, keep a daily snapshot, partitioned by month.

## Corrections after the fact
Never edit an order silently: record a reversing or return line, or a new version with `recorded_at`. A correction updates the rollup for the **original** date and follows the same two paths: a single correction recomputes in its own transaction, a bulk one goes through the outbox. The worker recomputes from the rollup and never adds deltas. A nightly reconciliation compares rollup with base tables.

## The two notes
They conflict only if one number serves both, so they do not share a store.

- **Priya (live, fast on poor signal):** refresh with the order; a small list response (summary fields, 20 rows, gzip, ETag); the phone shows the last list with its time while refreshing.
- **Tom (frozen once paid):** bonus is a separate, append-only ledger. A quarter's run stores amount, manager, inputs and rules version, under a unique `(salon_id, quarter)`. After payment no update or delete is allowed (revoked permissions plus trigger). A later correction changes health, not the paid bonus; any adjustment is a new row in a later quarter, if finance wants one. Quarter boundaries use the salon's time zone and the holder on its last day.

## Order of work
1. PostgreSQL schema, `local_date`, indexes; measure compute-on-read. It may carry us further than expected.
2. `account_health_current` with the in-transaction order refresh, then the outbox worker and nightly job.
3. Bonus ledger, before the first payment run.
4. Later: rollup (when history makes recompute slow), offline support, snapshots and trends, per-segment thresholds.

Left out on purpose: a streaming platform, separate analytics database and caching layer. A few writes a second does not justify them.

## Open questions
How do orders arrive and how late can they be? Real salon and manager counts? Must past health be reproducible? Are quarters calendar quarters everywhere?
