# Server architecture

The server is split into four small responsibilities. The shared package remains the only source
of public API contract types.

```text
HTTP request
    |
    v
routes/       Parse request input and write HTTP responses
    |
    v
services/     Coordinate application use cases and business workflows
    |
    v
repositories/ Read and map database records
    |
    v
SQLite
```

The health calculation is kept separate from persistence:

- `health/calc.ts` contains date and arithmetic helpers.
- `health/rules.ts` contains the assessment thresholds.
- `health/signals.ts` calculates the five health signals from plain input data.
- `repositories/health.repository.ts` loads the data needed by the calculation and applies either the live request-time view or the explicit salon-local 06:00 morning cutoff.
- `routes/query-parsers.ts` validates the additive `view=live|morning` query parameter. The shared response contract remains unchanged.

## Public types

All API request/response types continue to come from `shared/src/types.ts`. Types in repository
modules describe private SQLite rows; service types describe internal function inputs/results.
Neither category changes the API contract.

## Worklist query behaviour

The worklist loads the manager's accounts once, then loads chain members, orders, treatment links,
and closures in batches for all accounts. It calculates health in memory, sorts the full book,
computes status counts, applies optional filters, and finally paginates. This avoids running the
same set of health data queries independently for every salon in the book.

## Chain behaviour

The existing behaviour is preserved: an account is evaluated with its head office and its direct
branches. Chain closures are treated as closed only when every active chain member is closed for the same
local calendar dates. This is an explicit assessment assumption documented in `NOTES.md`: if any
member remains open, the chain remains operational.
