// Pure functions: plain data in, one Health object out. No database access.
import type { Health, Level, Reason, Status, Tier } from "../../../shared/src/types.ts";
import { addDays, closedDays, daysBetween, median, round } from "./calc.ts";
import type { Range } from "./calc.ts";
import { RULES } from "./rules.ts";

export type ProductInfo = { stocked: boolean; replacedBy: number | null };
export type Line = { date: string; kind: "sale" | "return"; productId: number; qty: number; pence: number };
export type Treatment = { addedOn: string; removedOn: string | null; productIds: number[] };

export type SalonData = {
  openedOn: string;
  lines: Line[]; // dates are already in the salon's time zone
  treatments: Treatment[];
  closures: Range[];
};

const TIER_RANK: Record<Tier, number> = { bronze: 0, silver: 1, gold: 2 };

/** The product sold today in place of `id`, or null when we cannot sell it at all. */
export function currentProduct(id: number, products: Map<number, ProductInfo>): number | null {
  const seen = new Set<number>();
  let at = id;
  while (!seen.has(at)) {
    seen.add(at);
    const next = products.get(at)?.replacedBy;
    if (next == null) break;
    at = next;
  }
  return products.get(at)?.stocked ? at : null;
}

export function tierFor(pence: number): Tier {
  if (pence >= RULES.tierPence.gold) return "gold";
  return pence >= RULES.tierPence.silver ? "silver" : "bronze";
}

type Window = { pence: number; qty: Map<number, number> };

function summarise(lines: Line[], range: Range, products: Map<number, ProductInfo>): Window {
  const result: Window = { pence: 0, qty: new Map() };
  for (const line of lines) {
    if (line.date < range.from || line.date > range.to) continue;
    result.pence += line.pence;
    const id = currentProduct(line.productId, products);
    if (id !== null) result.qty.set(id, (result.qty.get(id) ?? 0) + line.qty);
  }
  return result;
}

function menuProducts(treatments: Treatment[], products: Map<number, ProductInfo>): Set<number> {
  const ids = treatments.flatMap((t) => t.productIds).map((id) => currentProduct(id, products));
  return new Set(ids.filter((id): id is number => id !== null));
}

const ascending = (ids: Iterable<number>): number[] => [...ids].sort((a, b) => a - b);

function coverage(needed: Set<number>, current: Window): Health["signals"]["coverage"] {
  const covered = ascending([...needed].filter((id) => (current.qty.get(id) ?? 0) > 0));
  const missing = ascending([...needed].filter((id) => !covered.includes(id)));
  if (needed.size === 0) return { level: "ok", ratio: null, covered, missing };
  const ratio = covered.length / needed.size;
  const level: Level = ratio >= RULES.coverage.okFrom ? "ok" : ratio >= RULES.coverage.watchFrom ? "watch" : "risk";
  return { level, ratio: round(ratio, 2), covered, missing };
}

function cadence(data: SalonData, asOf: string): Health["signals"]["cadence"] {
  const dates = [...new Set(data.lines.filter((l) => l.kind === "sale" && l.date <= asOf).map((l) => l.date))].sort();
  const last = dates.at(-1);
  if (last === undefined) return { level: null, daysSinceLastOrder: null, usualGapDays: null };

  const openDays = (from: string, to: string) =>
    daysBetween(from, to) - closedDays({ from: addDays(from, 1), to }, data.closures);
  const daysSinceLastOrder = daysBetween(last, asOf);
  if (dates.length < RULES.cadence.minOrderDays) return { level: null, daysSinceLastOrder, usualGapDays: null };

  const usual = median(dates.slice(1).map((date, i) => openDays(dates[i]!, date)));
  const closedNow = data.closures.some((c) => c.from <= asOf && asOf <= c.to);
  const lateness = closedNow || usual <= 0 ? 0 : openDays(last, asOf) / usual;
  const level: Level =
    lateness > RULES.cadence.riskAbove ? "risk" : lateness > RULES.cadence.watchAbove ? "watch" : "ok";
  return { level, daysSinceLastOrder, usualGapDays: round(usual, 1) };
}

function dropped(
  data: SalonData,
  current: Window,
  windowStart: string,
  asOf: string,
  products: Map<number, ProductInfo>,
): Health["signals"]["dropped"] {
  const onMenu = menuProducts(
    data.treatments.filter((t) => t.addedOn <= asOf && (t.removedOn === null || t.removedOn > asOf)),
    products,
  );
  // Products used only by treatments the salon has since removed are not "lost" sales.
  const retired = menuProducts(
    data.treatments.filter((t) => t.removedOn !== null && t.removedOn <= asOf),
    products,
  );
  const earlier = new Map<number, { qty: number; dates: Set<string> }>();
  for (const line of data.lines) {
    if (line.date >= windowStart) continue;
    const id = currentProduct(line.productId, products);
    if (id === null) continue;
    const entry = earlier.get(id) ?? { qty: 0, dates: new Set<string>() };
    entry.qty += line.qty;
    if (line.kind === "sale") entry.dates.add(line.date);
    earlier.set(id, entry);
  }
  const lost = ascending(
    [...earlier]
      .filter(([, e]) => e.qty > 0 && e.dates.size >= RULES.dropped.minEarlierOrderDays)
      .map(([id]) => id)
      .filter((id) => (current.qty.get(id) ?? 0) <= 0 && (onMenu.has(id) || !retired.has(id))),
  );
  const level: Level = lost.length === 0 ? "ok" : lost.length < RULES.dropped.riskFrom ? "watch" : "risk";
  return { level, products: lost };
}

export function computeHealth(
  data: SalonData,
  products: Map<number, ProductInfo>,
  asOf: string,
  ids: { accountId: number; chainId: number | null },
): Health {
  const days = RULES.windowDays;
  const now: Range = { from: addDays(asOf, 1 - days), to: asOf };
  const before: Range = { from: addDays(asOf, 1 - 2 * days), to: addDays(asOf, -days) };
  const current = summarise(data.lines, now, products);
  const previous = summarise(data.lines, before, products);
  // A salon that opened part-way through the earlier window has nothing fair to compare with.
  const comparable = data.openedOn <= before.from;

  const needed = menuProducts(
    data.treatments.filter((t) => t.addedOn <= asOf && (t.removedOn === null || t.removedOn > asOf)),
    products,
  );

  const openNow = days - closedDays(now, data.closures);
  const openBefore = days - closedDays(before, data.closures);
  let revenueLevel: Level | null = null;
  let change: number | null = null;
  if (comparable && previous.pence > 0) {
    change = round((current.pence - previous.pence) / previous.pence, 2);
    if (openNow > 0 && openBefore > 0) {
      // Judge spend per open day, so a holiday closure is not read as lost business.
      // One division of whole numbers, so a drop of exactly 10% is not read as 9.999...%.
      const rate = (current.pence * openBefore - previous.pence * openNow) / (previous.pence * openNow);
      revenueLevel =
        rate <= RULES.revenue.riskAtOrBelow ? "risk" : rate <= RULES.revenue.watchAtOrBelow ? "watch" : "ok";
    }
  }

  const currentTier = tierFor(current.pence);
  const previousTier = comparable ? tierFor(previous.pence) : currentTier;
  const slipped = TIER_RANK[previousTier] - TIER_RANK[currentTier];

  const signals: Health["signals"] = {
    coverage: coverage(needed, current),
    cadence: cadence(data, asOf),
    dropped: dropped(data, current, now.from, asOf, products),
    revenue: { level: revenueLevel, currentPence: current.pence, previousPence: previous.pence, change },
    tier: { level: slipped >= 2 ? "risk" : slipped === 1 ? "watch" : "ok", current: currentTier, previous: previousTier },
  };

  const ordered: [Level | null, Reason][] = [
    [signals.coverage.level, "LOW_COVERAGE"],
    [signals.cadence.level, "LATE_ORDER"],
    [signals.dropped.level, "DROPPED_PRODUCTS"],
    [signals.revenue.level, "REVENUE_DOWN"],
    [signals.tier.level, "TIER_DOWN"],
  ];
  const flagged = ordered.filter(([level]) => level === "watch" || level === "risk");
  const status: Status = flagged.some(([level]) => level === "risk") ? "at_risk" : flagged.length > 0 ? "watch" : "healthy";

  return { ...ids, asOf, status, tier: currentTier, reasons: flagged.map(([, reason]) => reason), signals };
}

const STATUS_ORDER: Record<Status, number> = { at_risk: 0, watch: 1, healthy: 2 };

/** Worst first: status, then number of risks, then of reasons, then money at stake. */
export function byPriority(a: Health, b: Health): number {
  const risks = (h: Health) => Object.values(h.signals).filter((s) => s.level === "risk").length;
  const stake = (h: Health) => Math.max(h.signals.revenue.currentPence, h.signals.revenue.previousPence);
  return (
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
    risks(b) - risks(a) ||
    b.reasons.length - a.reasons.length ||
    stake(b) - stake(a) ||
    a.accountId - b.accountId
  );
}
