import type { DatabaseSync } from "node:sqlite";
import type {
  Account,
  ManagerInfo,
  MenuTreatment,
  Order,
  Product,
} from "../../../shared/src/types.ts";
import { notFound } from "../errors.ts";
import { localDate } from "../health/calc.ts";
import {
  findAccount,
  listAccounts,
  listMenu,
  listOrders,
  listProducts,
} from "../repositories/account.repository.ts";

export function getManagerAccounts(
  db: DatabaseSync,
  manager: ManagerInfo,
  asOf: string,
): Account[] {
  return listAccounts(db, manager, asOf);
}

/** Returns an account only if it exists in the manager's book on `asOf`. */
export function getManagerAccount(
  db: DatabaseSync,
  manager: ManagerInfo,
  accountId: number,
  asOf: string,
): Account {
  const account = findAccount(db, manager, accountId, asOf);
  if (!account) throw notFound();
  return account;
}

/** Loads an account's orders and optionally limits them to a historical date. */
export function getAccountOrders(
  db: DatabaseSync,
  account: Account,
  asOf?: string,
): Order[] {
  const orders = listOrders(db, account.id);
  return asOf === undefined
    ? orders
    : orders.filter((order) => localDate(order.placedAt, account.timezone) <= asOf);
}

/** Loads a salon's menu as it existed on the requested date. */
export function getAccountMenu(
  db: DatabaseSync,
  accountId: number,
  asOf?: string,
): MenuTreatment[] {
  const menu = listMenu(db, accountId);
  if (asOf === undefined) return menu;

  return menu
    .filter((treatment) => treatment.addedOn <= asOf)
    .map((treatment) => ({
      ...treatment,
      removedOn: treatment.removedOn !== null && treatment.removedOn > asOf
        ? null
        : treatment.removedOn,
    }));
}

export function getProducts(db: DatabaseSync): Product[] {
  return listProducts(db);
}


/** Returns the head office and all branches for the requested account's chain. */
export function getManagerChainMembers(
  db: DatabaseSync,
  manager: ManagerInfo,
  account: Account,
  asOf: string,
): Account[] {
  const headOfficeId = account.parentId ?? account.id;
  return listAccounts(db, manager, asOf)
    .filter((member) => (member.parentId ?? member.id) === headOfficeId)
    .sort((left, right) => {
      if (left.id === headOfficeId) return -1;
      if (right.id === headOfficeId) return 1;
      return left.name.localeCompare(right.name) || left.id - right.id;
    });
}
