import type { DatabaseSync } from "node:sqlite";
import type { Health, ManagerInfo, Worklist } from "../../../shared/src/types.ts";
import { listAccounts } from "../repositories/account.repository.ts";
import { getAccountsHealth } from "./health.service.ts";
import { byPriority } from "../health/signals.ts";
import type { HealthView } from "../health/calc.ts";

type WorklistFilters = {
  status?: Health["status"];
  search: string;
  page: number;
  pageSize: number;
};

type StatusCounts = {
  all: number;
  at_risk: number;
  watch: number;
  healthy: number;
};

export type WorklistResult = {
  worklist: Worklist;
  statusCounts: StatusCounts;
};

/** Builds the prioritised worklist, applies filters, then paginates the results. */
export function getManagerWorklist(
  db: DatabaseSync,
  manager: ManagerInfo,
  asOf: string,
  filters: WorklistFilters,
  view: HealthView = "live",
  now: Date = new Date(),
): WorklistResult {
  // A chain is represented once by its head office. Branch ownership follows
  // the head-office assignment, as confirmed by the product owner.
  const accounts = listAccounts(db, manager, asOf)
    .filter((account) => account.parentId === null && account.openedOn <= asOf);
  const healthByAccount = getAccountsHealth(db, accounts, asOf, view, now);

  const ranked = accounts
    .map((account) => {
      const health = healthByAccount.get(account.id);
      if (!health) throw new Error(`Health was not calculated for account ${account.id}`);
      return { account, health };
    })
    .sort((left, right) => byPriority(left.health, right.health));

  const statusCounts: StatusCounts = {
    all: ranked.length,
    at_risk: 0,
    watch: 0,
    healthy: 0,
  };

  for (const { health } of ranked) {
    statusCounts[health.status] += 1;
  }

  const filtered = ranked.filter(({ account, health }) => {
    const matchesStatus = filters.status === undefined || health.status === filters.status;
    const searchableText = `${account.name} ${account.city}`.toLowerCase();
    return matchesStatus && searchableText.includes(filters.search);
  });

  const offset = (filters.page - 1) * filters.pageSize;
  const items = filtered
    .slice(offset, offset + filters.pageSize)
    .map(({ health }) => health);

  return {
    worklist: {
      asOf,
      page: filters.page,
      pageSize: filters.pageSize,
      total: filtered.length,
      items,
    },
    statusCounts,
  };
}
