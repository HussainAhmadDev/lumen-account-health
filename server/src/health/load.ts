import type { DatabaseSync } from "node:sqlite";
import type { Account, Health } from "../../../shared/src/types.ts";
import { commonClosures, localDate } from "./calc.ts";
import { computeHealth } from "./signals.ts";
import type { Line, ProductInfo, SalonData, Treatment } from "./signals.ts";
import { listMenu, listProducts } from "../accounts.ts";

/** The salon that heads the account's chain, or the salon itself. */
function headOf(account: Account): number {
  return account.parentId ?? account.id;
}

/** Health of one account. A chain is judged as a whole: head office may order for branches. */
export function accountHealth(
  db: DatabaseSync,
  account: Account,
  asOf: string,
  products: Map<number, ProductInfo> = productMap(db),
): Health {
  const head = headOf(account);
  const members = db
    .prepare("SELECT id, timezone, opened_on, parent_id FROM salon WHERE id = ? OR parent_id = ? ORDER BY id")
    .all(head, head) as { id: number; timezone: string; opened_on: string; parent_id: number | null }[];

  const lines: Line[] = [];
  const treatments: Treatment[] = [];
  const orderLines = db.prepare(
    `SELECT o.placed_at, o.kind, l.product_id, l.qty, l.qty * l.unit_price_pence AS pence
       FROM sales_order o JOIN order_line l ON l.order_id = o.id
      WHERE o.salon_id = ?`,
  );
  for (const member of members) {
    const rows = orderLines.all(member.id) as {
      placed_at: string; kind: "sale" | "return"; product_id: number; qty: number; pence: number;
    }[];
    for (const row of rows) {
      const date = localDate(row.placed_at, member.timezone);
      if (date <= asOf) {
        lines.push({ date, kind: row.kind, productId: row.product_id, qty: row.qty, pence: row.pence });
      }
    }
    treatments.push(...listMenu(db, member.id));
  }

  const closedRanges = db.prepare('SELECT from_date AS "from", to_date AS "to" FROM closure WHERE salon_id = ?');
  const closures = commonClosures(members.map((member) => closedRanges.all(member.id) as SalonData["closures"]));
  const openedOn = members.map((m) => m.opened_on).sort()[0]!;
  const chainId = members.length > 1 || account.parentId !== null ? head : null;

  return computeHealth({ openedOn, lines, treatments, closures }, products, asOf, { accountId: account.id, chainId });
}

export function productMap(db: DatabaseSync): Map<number, ProductInfo> {
  return new Map(listProducts(db).map((p) => [p.id, p]));
}
