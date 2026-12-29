import type { DatabaseSync } from "node:sqlite";
import type { Account } from "../../../shared/src/types.ts";
import { commonClosures, isIncludedInHealthView, localDate } from "../health/calc.ts";
import type { HealthView, Range } from "../health/calc.ts";
import type { Line, ProductInfo, SalonData, Treatment } from "../health/signals.ts";
import { listProducts } from "./account.repository.ts";

type ChainMemberRow = {
  id: number;
  parent_id: number | null;
  timezone: string;
  opened_on: string;
};

type OrderLineRow = {
  salon_id: number;
  placed_at: string;
  kind: "sale" | "return";
  product_id: number;
  qty: number;
  pence: number;
};

type TreatmentRow = {
  id: number;
  salon_id: number;
  added_on: string;
  removed_on: string | null;
};

type TreatmentProductRow = {
  treatment_id: number;
  product_id: number;
};

type ClosureRow = Range & { salon_id: number };

export type AccountHealthData = {
  data: SalonData;
  chainId: number | null;
};

function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

function chainHeadId(account: Account): number {
  return account.parentId ?? account.id;
}

/** Loads each account's chain members with one query for the whole requested set. */
function loadMembersByHead(
  db: DatabaseSync,
  headIds: number[],
): Map<number, ChainMemberRow[]> {
  const membersByHead = new Map<number, ChainMemberRow[]>(
    headIds.map((headId) => [headId, []]),
  );
  if (headIds.length === 0) return membersByHead;

  const ids = placeholders(headIds.length);
  const rows = db
    .prepare(
      `SELECT id, parent_id, timezone, opened_on
         FROM salon
        WHERE id IN (${ids}) OR parent_id IN (${ids})
        ORDER BY id`,
    )
    .all(...headIds, ...headIds) as ChainMemberRow[];

  const requestedHeads = new Set(headIds);
  for (const row of rows) {
    const headId = requestedHeads.has(row.id) ? row.id : row.parent_id;
    if (headId === null || headId === undefined) continue;
    membersByHead.get(headId)?.push(row);
  }

  return membersByHead;
}

function getAllMemberIds(membersByHead: Map<number, ChainMemberRow[]>): number[] {
  return [...new Set([...membersByHead.values()].flatMap((members) => members.map(({ id }) => id)))];
}

function loadLinesBySalon(
  db: DatabaseSync,
  memberIds: number[],
  members: ChainMemberRow[],
  asOf: string,
  view: HealthView,
  now: Date,
): Map<number, Line[]> {
  const linesBySalon = new Map<number, Line[]>();
  if (memberIds.length === 0) return linesBySalon;

  const timezoneBySalon = new Map(members.map((member) => [member.id, member.timezone]));
  const ids = placeholders(memberIds.length);
  const rows = db
    .prepare(
      `SELECT o.salon_id, o.placed_at, o.kind, l.product_id, l.qty,
              l.qty * l.unit_price_pence AS pence
         FROM sales_order o
         JOIN order_line l ON l.order_id = o.id
        WHERE o.salon_id IN (${ids})
        ORDER BY o.placed_at, o.id, l.product_id`,
    )
    .all(...memberIds) as OrderLineRow[];

  for (const row of rows) {
    const timezone = timezoneBySalon.get(row.salon_id);
    if (!timezone) continue;

    const date = localDate(row.placed_at, timezone);
    if (!isIncludedInHealthView(row.placed_at, timezone, asOf, view, now)) continue;

    const lines = linesBySalon.get(row.salon_id) ?? [];
    lines.push({
      date,
      kind: row.kind,
      productId: row.product_id,
      qty: row.qty,
      pence: row.pence,
    });
    linesBySalon.set(row.salon_id, lines);
  }

  return linesBySalon;
}

function loadTreatmentsBySalon(
  db: DatabaseSync,
  memberIds: number[],
): Map<number, Treatment[]> {
  const treatmentsBySalon = new Map<number, Treatment[]>();
  if (memberIds.length === 0) return treatmentsBySalon;

  const ids = placeholders(memberIds.length);
  const rows = db
    .prepare(
      `SELECT id, salon_id, added_on, removed_on
         FROM treatment
        WHERE salon_id IN (${ids})
        ORDER BY salon_id, added_on, id`,
    )
    .all(...memberIds) as TreatmentRow[];

  if (rows.length === 0) return treatmentsBySalon;

  const treatmentIds = rows.map(({ id }) => id);
  const treatmentPlaceholders = placeholders(treatmentIds.length);
  const links = db
    .prepare(
      `SELECT treatment_id, product_id
         FROM treatment_product
        WHERE treatment_id IN (${treatmentPlaceholders})
        ORDER BY treatment_id, product_id`,
    )
    .all(...treatmentIds) as TreatmentProductRow[];

  const treatmentById = new Map<number, Treatment>();
  for (const row of rows) {
    const treatment: Treatment = {
      addedOn: row.added_on,
      removedOn: row.removed_on,
      productIds: [],
    };
    treatmentById.set(row.id, treatment);

    const salonTreatments = treatmentsBySalon.get(row.salon_id) ?? [];
    salonTreatments.push(treatment);
    treatmentsBySalon.set(row.salon_id, salonTreatments);
  }

  for (const link of links) {
    treatmentById.get(link.treatment_id)?.productIds.push(link.product_id);
  }

  return treatmentsBySalon;
}

function loadClosuresBySalon(
  db: DatabaseSync,
  memberIds: number[],
): Map<number, Range[]> {
  const closuresBySalon = new Map<number, Range[]>();
  if (memberIds.length === 0) return closuresBySalon;

  const ids = placeholders(memberIds.length);
  const rows = db
    .prepare(
      `SELECT salon_id, from_date AS "from", to_date AS "to"
         FROM closure
        WHERE salon_id IN (${ids})
        ORDER BY salon_id, from_date, to_date`,
    )
    .all(...memberIds) as ClosureRow[];

  for (const row of rows) {
    const closures = closuresBySalon.get(row.salon_id) ?? [];
    closures.push({ from: row.from, to: row.to });
    closuresBySalon.set(row.salon_id, closures);
  }

  return closuresBySalon;
}

function buildChainData(
  account: Account,
  members: ChainMemberRow[],
  linesBySalon: Map<number, Line[]>,
  treatmentsBySalon: Map<number, Treatment[]>,
  closuresBySalon: Map<number, Range[]>,
  asOf: string,
): AccountHealthData {
  const activeMembers = members.filter(({ opened_on }) => opened_on <= asOf);
  const memberIds = activeMembers.map(({ id }) => id);
  // Chain eligibility follows the head office, not the earliest branch date.
  const headOffice = members.find(({ id }) => id === chainHeadId(account));
  const openedOn = headOffice?.opened_on ?? account.openedOn;

  return {
    data: {
      openedOn,
      lines: memberIds.flatMap((id) => linesBySalon.get(id) ?? []),
      treatments: memberIds.flatMap((id) => treatmentsBySalon.get(id) ?? []),
      closures: commonClosures(activeMembers.map(({ id }) => closuresBySalon.get(id) ?? [])),
    },
    chainId: members.length > 1 || account.parentId !== null
      ? chainHeadId(account)
      : null,
  };
}

/**
 * Loads health inputs for several accounts, batching each table read across the full set.
 * The returned data is plain domain input; calculations belong in the health service.
 */
export function loadAccountHealthData(
  db: DatabaseSync,
  accounts: Account[],
  asOf: string,
  view: HealthView = "live",
  now: Date = new Date(),
): Map<number, AccountHealthData> {
  if (accounts.length === 0) return new Map();

  const headIds = [...new Set(accounts.map(chainHeadId))];
  const membersByHead = loadMembersByHead(db, headIds);
  const memberIds = getAllMemberIds(membersByHead);
  const allMembers = [...membersByHead.values()].flat();

  const linesBySalon = loadLinesBySalon(db, memberIds, allMembers, asOf, view, now);
  const treatmentsBySalon = loadTreatmentsBySalon(db, memberIds);
  const closuresBySalon = loadClosuresBySalon(db, memberIds);

  const result = new Map<number, AccountHealthData>();
  for (const account of accounts) {
    const members = membersByHead.get(chainHeadId(account)) ?? [];
    result.set(
      account.id,
      buildChainData(
        account,
        members,
        linesBySalon,
        treatmentsBySalon,
        closuresBySalon,
        asOf,
      ),
    );
  }

  return result;
}

export function productMap(db: DatabaseSync): Map<number, ProductInfo> {
  return new Map(
    listProducts(db).map((product) => [product.id, {
      stocked: product.stocked,
      replacedBy: product.replacedBy,
    }]),
  );
}
