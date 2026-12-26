# Notes

## Running
Node 24: `npm ci && npm run seed && npm run dev`. Tests: `npm test`. Use `asOf=2026-11-30`.

## Questions for the product owner
**Not yet sent; no answers yet.** The assumption in use is shown for each. Thresholds are in `server/src/health/rules.ts`.

| Question | Assumption |
|---|---|
| Does "quarterly spend" mean the calendar quarter or a rolling one? | **Not confirmed.** Rolling 90 days, matching "look at the last 90 days"; the previous tier uses the 90 days before. Not calendar-quarter logic |
| Tier thresholds? | Gold from £10,000, silver from £5,000, on that net spend |
| Coverage levels? | ok from 80%, watch from 50%, else risk |
| When is an order late? | Over 1.5x the usual gap is watch, over 2x is risk; usual = median gap; needs 3 order days |
| What counts as dropped? | Bought on 2+ days before the window, none (net) in it; 1-2 watch, 3+ risk |
| Revenue levels? | Down 10% watch, down 25% risk |
| Tier slip levels? | One tier watch, two risk |
| Overall status? | Any risk = at_risk; any watch = watch |
| Worklist order within a status? | More risks, then more reasons, then more money at stake |
| Should a chain appear once or per branch in the lead's list? | Every account is listed, as the brief says; a chain shares one set of figures |
| Can a head office's manager open its branches? | Only if the branch is assigned to them (strict reading of "book") |

## Choices made from the data
- A replaced product counts as its successor. Unstocked products with no successor are ignored.
- Returns reduce quantity and spend. They do not count as orders for cadence.
- Order dates are in the salon's time zone.
- Chains are pooled, because head office orders while the branches hold the menus.
- A chain counts as closed only on days when every member (head office and branches) is closed. One closed branch is not pro-rated.
- Access on every route (health, worklist, accounts, menu, orders) follows the book held on the requested `asOf`, past or future, as the brief says. Without `asOf`, it is today's date in London.
- With `asOf`, the menu and order routes return nothing newer than that date.
- Optional additions that leave response bodies unchanged: `status` and `q` on the worklist (applied to the whole book before paging, so `total` then counts matches), per-status counts in an `x-status-counts` header, and `ids` on `/api/accounts`.
- Closed days are left out of cadence, and revenue *level* compares spend per open day. `change` stays the raw figure, so a level can differ from what `change` alone suggests.
- A menu item removed on `asOf` is off the menu. Products used only by removed treatments are not "dropped".
- Revenue is `null` if the salon opened during the previous window or had no spend in it; its previous tier is then the current one.
- Salons not yet open on `asOf` are left off the list.

## Known limits / next
- Compute on read; see DESIGN.md.
- Two same-time orders for salon 45 look like a possible duplicate. Both are counted; I would ask.
- Tier is not adjusted for closures.
- The worklist still computes health for the whole book on each request; only the response and the names are paged. See DESIGN.md for precomputing.
- No automated web tests in the repository; browser checks were run by script outside it.
