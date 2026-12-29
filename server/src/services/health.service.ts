import type { DatabaseSync } from "node:sqlite";
import type { Account, Health } from "../../../shared/src/types.ts";
import { computeHealth } from "../health/signals.ts";
import type { HealthView } from "../health/calc.ts";
import { loadAccountHealthData, productMap } from "../repositories/health.repository.ts";

/** Calculates health for multiple accounts using data loaded in batches. */
export function getAccountsHealth(
  db: DatabaseSync,
  accounts: Account[],
  asOf: string,
  view: HealthView = "live",
  now: Date = new Date(),
): Map<number, Health> {
  if (accounts.length === 0) return new Map();

  const healthDataByAccount = loadAccountHealthData(db, accounts, asOf, view, now);
  const products = productMap(db);
  const result = new Map<number, Health>();

  for (const account of accounts) {
    const healthData = healthDataByAccount.get(account.id);
    if (!healthData) {
      throw new Error(`Health data could not be loaded for account ${account.id}`);
    }

    result.set(
      account.id,
      computeHealth(healthData.data, products, asOf, {
        accountId: account.id,
        chainId: healthData.chainId,
      }),
    );
  }

  return result;
}

export function getAccountHealth(
  db: DatabaseSync,
  account: Account,
  asOf: string,
  view: HealthView = "live",
  now: Date = new Date(),
): Health {
  const health = getAccountsHealth(db, [account], asOf, view, now).get(account.id);
  if (!health) throw new Error(`Health could not be calculated for account ${account.id}`);
  return health;
}
