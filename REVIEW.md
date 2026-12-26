# Review of PR #41: quarterly bonus job

Sam, the rules are easy to follow and the job runs in a transaction. I would not merge it yet: it can pay the wrong person, pay twice, and show one manager another's money. I applied the diff to the starter code and ran it on the seed data.

What works: the rules are documented next to the code, queries are parameterised, the job is transactional and only a lead can run it.

## Blockers
1. **Running twice pays twice.** Two runs of 2026-Q3 both report `written: 10` and totals double. Add a unique key on `(salon_id, quarter)` and decide what a re-run does. Paid rows must never be updated or deleted, so record paid state (or make a completed run final).
2. **Any manager can read anyone's bonus.** `GET /api/bonus?managerId=2` with Hannah's token returns Marcus's rows. Only a lead may pass `managerId`.
3. **Wrong manager.** `managerFor` takes today's open assignment, not the holder on the last day of the quarter. Salon 37 moved on 1 October, yet its Q3 bonus goes to the new manager.
4. **Last day of the quarter is dropped.** `day < range.end` should be `<=`.
5. **Dates use UTC.** `placed_at.slice(0, 10)` ignores the salon's time zone, which finance requires. Late-evening New York orders can move into the next quarter.
6. **Unfinished quarters can be run.** Nothing stops running 2026-Q4 today and freezing partial figures. Reject until the quarter has ended in every salon's time zone.
7. **Money is floating-point pounds** in `amount`. The agreed rule is integer pence in `amount_pence`.

## Should fix before merge
8. **Product replacements count as "new".** A salon moving from Vellora Permanent Colour to its Plus successor earns a bonus for buying the same thing. Map `replaced_by` chains first.
9. **Fully returned products count as bought.** Only positive lines are added to the set; use net quantity per product.
10. **No previous spend means automatic eligibility.** New salons, and Q1 2026 (history starts December 2025), pass the "did not fall" test against little or nothing. Please confirm the intent with finance.
11. **Chain branches are excluded** by `parent_id IS NULL`, and their own orders would be ignored. Branches have no orders in the seed, but pool the chain's lines so this cannot go wrong silently.
12. **Auditors cannot reconstruct a payment.** Store the inputs: both spend figures, the new products, rule version and run id.
13. **No tests.** Cover 3 to 6, re-running, and authorisation.

## Minor
- Finance runs the job 10 working days after quarter end. Say whether the code or the process enforces that, since late corrections change the result.
- `GET` without `quarter` sums every quarter; validate `quarter` and `managerId`.
- A non-lead running the job gets 404; 403 is clearer, if the API's conventions allow.
- The job reads all of a salon's orders twice and queries lines order by order. Filter by date and join.
- A salon with no holder is skipped silently; report it.
