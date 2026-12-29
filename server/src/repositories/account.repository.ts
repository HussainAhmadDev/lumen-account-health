import type { DatabaseSync } from "node:sqlite";
import type {
  Account,
  ManagerInfo,
  MenuTreatment,
  Order,
  Product,
} from "../../../shared/src/types.ts";

type SalonRow = {
  id: number;
  name: string;
  city: string;
  timezone: string;
  parent_id: number | null;
  opened_on: string;
};

type OrderRow = {
  id: number;
  placed_at: string;
  kind: "sale" | "return";
};

type OrderLineRow = {
  order_id: number;
  product_id: number;
  qty: number;
  unit_price_pence: number;
};

type TreatmentRow = {
  id: number;
  name: string;
  added_on: string;
  removed_on: string | null;
};

type TreatmentProductRow = {
  treatment_id: number;
  product_id: number;
};

type ProductRow = {
  id: number;
  sku: string;
  name: string;
  category: string;
  unit_price_pence: number;
  stocked: number;
  replaced_by: number | null;
};

const SALON_COLUMNS = "s.id, s.name, s.city, s.timezone, s.parent_id, s.opened_on";

function mapSalon(row: SalonRow): Account {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    timezone: row.timezone,
    parentId: row.parent_id,
    openedOn: row.opened_on,
  };
}

/** Returns the accounts assigned to a manager on the requested date. */
export function listAccounts(
  db: DatabaseSync,
  manager: ManagerInfo,
  asOf: string,
): Account[] {
  const rows = manager.role === "lead"
    ? db
        .prepare(`SELECT ${SALON_COLUMNS} FROM salon s ORDER BY s.name, s.id`)
        .all() as SalonRow[]
    : db
        .prepare(
          `SELECT ${SALON_COLUMNS}
             FROM salon s
            WHERE EXISTS (
              SELECT 1
                FROM assignment a
               WHERE a.salon_id = COALESCE(s.parent_id, s.id)
                 AND a.manager_id = ?
                 AND a.from_date <= ?
                 AND (a.to_date IS NULL OR a.to_date >= ?)
            )
            ORDER BY s.name, s.id`,
        )
        .all(manager.id, asOf, asOf) as SalonRow[];

  return rows.map(mapSalon);
}

/** Finds one account only when the manager owns it on the requested date. */
export function findAccount(
  db: DatabaseSync,
  manager: ManagerInfo,
  accountId: number,
  asOf: string,
): Account | undefined {
  const assignmentCondition = manager.role === "lead"
    ? ""
    : `AND EXISTS (
         SELECT 1
           FROM assignment a
          WHERE a.salon_id = COALESCE(s.parent_id, s.id)
            AND a.manager_id = ?
            AND a.from_date <= ?
            AND (a.to_date IS NULL OR a.to_date >= ?)
       )`;

  const statement = db.prepare(
    `SELECT ${SALON_COLUMNS}
       FROM salon s
      WHERE s.id = ? ${assignmentCondition}
      LIMIT 1`,
  );

  const row = manager.role === "lead"
    ? statement.get(accountId) as SalonRow | undefined
    : statement.get(accountId, manager.id, asOf, asOf) as SalonRow | undefined;

  return row ? mapSalon(row) : undefined;
}

/** Returns orders and their lines for one salon, newest order first. */
export function listOrders(db: DatabaseSync, accountId: number): Order[] {
  const orders = db
    .prepare(
      `SELECT id, placed_at, kind
         FROM sales_order
        WHERE salon_id = ?
        ORDER BY placed_at DESC, id DESC`,
    )
    .all(accountId) as OrderRow[];

  const lines = db
    .prepare(
      `SELECT l.order_id, l.product_id, l.qty, l.unit_price_pence
         FROM order_line l
         JOIN sales_order o ON o.id = l.order_id
        WHERE o.salon_id = ?
        ORDER BY l.order_id, l.product_id`,
    )
    .all(accountId) as OrderLineRow[];

  const orderById = new Map<number, Order>();
  const result = orders.map((row): Order => {
    const order: Order = {
      id: row.id,
      placedAt: row.placed_at,
      kind: row.kind,
      lines: [],
    };
    orderById.set(order.id, order);
    return order;
  });

  for (const row of lines) {
    orderById.get(row.order_id)?.lines.push({
      productId: row.product_id,
      qty: row.qty,
      unitPricePence: row.unit_price_pence,
    });
  }

  return result;
}

/** Returns a salon's treatments, including the products required by each treatment. */
export function listMenu(db: DatabaseSync, accountId: number): MenuTreatment[] {
  const treatments = db
    .prepare(
      `SELECT id, name, added_on, removed_on
         FROM treatment
        WHERE salon_id = ?
        ORDER BY added_on, id`,
    )
    .all(accountId) as TreatmentRow[];

  const productLinks = db
    .prepare(
      `SELECT tp.treatment_id, tp.product_id
         FROM treatment_product tp
         JOIN treatment t ON t.id = tp.treatment_id
        WHERE t.salon_id = ?
        ORDER BY tp.treatment_id, tp.product_id`,
    )
    .all(accountId) as TreatmentProductRow[];

  const treatmentById = new Map<number, MenuTreatment>();
  const result = treatments.map((row): MenuTreatment => {
    const treatment: MenuTreatment = {
      id: row.id,
      name: row.name,
      addedOn: row.added_on,
      removedOn: row.removed_on,
      productIds: [],
    };
    treatmentById.set(treatment.id, treatment);
    return treatment;
  });

  for (const link of productLinks) {
    treatmentById.get(link.treatment_id)?.productIds.push(link.product_id);
  }

  return result;
}

/** Returns the product catalogue in the shape used by the API. */
export function listProducts(db: DatabaseSync): Product[] {
  const rows = db
    .prepare(
      `SELECT id, sku, name, category, unit_price_pence, stocked, replaced_by
         FROM product
        ORDER BY id`,
    )
    .all() as ProductRow[];

  return rows.map((row) => ({
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    unitPricePence: row.unit_price_pence,
    stocked: row.stocked === 1,
    replacedBy: row.replaced_by,
  }));
}
