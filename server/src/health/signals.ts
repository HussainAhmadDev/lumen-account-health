// Pure functions: plain data in, one Health object out. No database access.
import type { Health, Level, Reason, Status, Tier } from "../../../shared/src/types.ts";
import { addDays, closedDays, daysBetween, median, round } from "./calc.ts";
import type { Range } from "./calc.ts";
import { RULES } from "./rules.ts";

export type ProductInfo = {
  stocked: boolean;
  replacedBy: number | null;
};

export type Line = {
  date: string;
  kind: "sale" | "return";
  productId: number;
  qty: number;
  pence: number;
};

export type Treatment = {
  addedOn: string;
  removedOn: string | null;
  productIds: number[];
};

export type SalonData = {
  openedOn: string;
  lines: Line[]; // Dates are already converted to the salon's local time zone.
  treatments: Treatment[];
  closures: Range[];
};

type SpendWindow = {
  pence: number;
  quantityByProduct: Map<number, number>;
};

const TIER_RANK: Record<Tier, number> = {
  bronze: 0,
  silver: 1,
  gold: 2,
};

/** Resolves a discontinued product to its current successor, or null if unavailable. */
export function currentProduct(
  productId: number,
  products: Map<number, ProductInfo>,
): number | null {
  const visited = new Set<number>();
  let currentId = productId;

  while (!visited.has(currentId)) {
    visited.add(currentId);

    const replacementId = products.get(currentId)?.replacedBy;
    if (replacementId === null || replacementId === undefined) break;
    currentId = replacementId;
  }

  return products.get(currentId)?.stocked ? currentId : null;
}

export function tierFor(spendPence: number): Tier {
  if (spendPence >= RULES.tierPence.gold) return "gold";
  return spendPence >= RULES.tierPence.silver ? "silver" : "bronze";
}

function quarterRangeEndingBefore(asOf: string, quartersBack: number): Range {
  const date = new Date(`${asOf}T00:00:00Z`);
  const currentQuarterStartMonth = Math.floor(date.getUTCMonth() / 3) * 3;
  const quarterStart = new Date(Date.UTC(
    date.getUTCFullYear(),
    currentQuarterStartMonth - 3 * quartersBack,
    1,
  ));
  const nextQuarterStart = new Date(Date.UTC(
    quarterStart.getUTCFullYear(),
    quarterStart.getUTCMonth() + 3,
    1,
  ));
  return {
    from: quarterStart.toISOString().slice(0, 10),
    to: addDays(nextQuarterStart.toISOString().slice(0, 10), -1),
  };
}

function netValue(value: number, kind: Line["kind"]): number {
  // The seed stores return quantities as negative values. Normalise by order
  // kind as well, so a positive return line cannot accidentally increase spend.
  return kind === "return" ? -Math.abs(value) : value;
}

function spendInRange(lines: Line[], range: Range): number {
  return lines.reduce(
    (total, line) => total + (
      line.date >= range.from && line.date <= range.to
        ? netValue(line.pence, line.kind)
        : 0
    ),
    0,
  );
}

function summariseSpend(
  lines: Line[],
  range: Range,
  products: Map<number, ProductInfo>,
): SpendWindow {
  const result: SpendWindow = {
    pence: 0,
    quantityByProduct: new Map(),
  };

  for (const line of lines) {
    if (line.date < range.from || line.date > range.to) continue;

    // A return reduces the period in which the return itself occurred.
    result.pence += netValue(line.pence, line.kind);

    const productId = currentProduct(line.productId, products);
    if (productId === null) continue;

    const previousQuantity = result.quantityByProduct.get(productId) ?? 0;
    result.quantityByProduct.set(
      productId,
      previousQuantity + netValue(line.qty, line.kind),
    );
  }

  return result;
}

function getCurrentMenuProducts(
  treatments: Treatment[],
  products: Map<number, ProductInfo>,
): Set<number> {
  const productIds = treatments
    .flatMap((treatment) => treatment.productIds)
    .map((productId) => currentProduct(productId, products));

  return new Set(productIds.filter((id): id is number => id !== null));
}

function sortProductIds(productIds: Iterable<number>): number[] {
  return [...productIds].sort((left, right) => left - right);
}

function calculateCoverage(
  requiredProducts: Set<number>,
  currentSpend: SpendWindow,
): Health["signals"]["coverage"] {
  const covered = sortProductIds(
    [...requiredProducts].filter(
      (productId) => (currentSpend.quantityByProduct.get(productId) ?? 0) > 0,
    ),
  );
  const coveredSet = new Set(covered);
  const missing = sortProductIds(
    [...requiredProducts].filter((productId) => !coveredSet.has(productId)),
  );

  if (requiredProducts.size === 0) {
    return { level: "ok", ratio: null, covered, missing };
  }

  const ratio = covered.length / requiredProducts.size;
  const level: Level = ratio >= RULES.coverage.okFrom
    ? "ok"
    : ratio >= RULES.coverage.watchFrom
      ? "watch"
      : "risk";

  return {
    level,
    ratio: round(ratio, 2),
    covered,
    missing,
  };
}

function calculateCadence(
  data: SalonData,
  asOf: string,
): Health["signals"]["cadence"] {
  const orderDates = [
    ...new Set(
      data.lines
        .filter((line) => line.kind === "sale" && line.date <= asOf)
        .map((line) => line.date),
    ),
  ].sort();

  if (orderDates.length < RULES.cadence.minOrderDays) {
    return { level: null, daysSinceLastOrder: null, usualGapDays: null };
  }

  const recentOrderDates = orderDates.slice(-(RULES.cadence.gapCount + 1));
  const openDaysBetween = (from: string, to: string) => Math.max(
    1,
    daysBetween(from, to) - closedDays(
      { from: addDays(from, 1), to },
      data.closures,
    ),
  );
  const gaps = recentOrderDates.slice(1).map((date, index) =>
    openDaysBetween(recentOrderDates[index]!, date),
  );
  const usualGap = Math.max(1, median(gaps));
  const lastOrderDate = orderDates.at(-1)!;
  const daysSinceLastOrder = Math.max(0, daysBetween(lastOrderDate, asOf) - closedDays(
    { from: addDays(lastOrderDate, 1), to: asOf },
    data.closures,
  ));
  // Closure days have already been removed from both elapsed time and gaps.
  const lateness = daysSinceLastOrder / usualGap;

  const level: Level = lateness > RULES.cadence.riskAbove
    ? "risk"
    : lateness > RULES.cadence.watchAbove
      ? "watch"
      : "ok";

  return {
    level,
    daysSinceLastOrder,
    usualGapDays: round(usualGap, 1),
  };
}

function calculateDroppedProducts(
  previousSpend: SpendWindow,
  currentSpend: SpendWindow,
): Health["signals"]["dropped"] {
  const droppedProductIds = sortProductIds(
    [...previousSpend.quantityByProduct]
      .filter(([productId, previousQuantity]) =>
        previousQuantity > 0 && (currentSpend.quantityByProduct.get(productId) ?? 0) <= 0,
      )
      .map(([productId]) => productId),
  );

  const level: Level = droppedProductIds.length === 0
    ? "ok"
    : droppedProductIds.length < RULES.dropped.riskFrom
      ? "watch"
      : "risk";

  return { level, products: droppedProductIds };
}

export function computeHealth(
  data: SalonData,
  products: Map<number, ProductInfo>,
  asOf: string,
  ids: { accountId: number; chainId: number | null },
): Health {
  const windowDays = RULES.windowDays;
  const currentRange: Range = {
    from: addDays(asOf, 1 - windowDays),
    to: asOf,
  };
  const previousRange: Range = {
    from: addDays(asOf, 1 - 2 * windowDays),
    to: addDays(asOf, -windowDays),
  };

  const currentSpend = summariseSpend(data.lines, currentRange, products);
  const previousSpend = summariseSpend(data.lines, previousRange, products);

  const activeTreatments = data.treatments.filter(
    (treatment) =>
      treatment.addedOn <= asOf &&
      (treatment.removedOn === null || treatment.removedOn > asOf),
  );
  const requiredProducts = getCurrentMenuProducts(activeTreatments, products);

  const currentTierRange = quarterRangeEndingBefore(asOf, 1);
  const previousTierRange = quarterRangeEndingBefore(asOf, 2);
  const currentQuarterSpend = spendInRange(data.lines, currentTierRange);
  const previousQuarterSpend = spendInRange(data.lines, previousTierRange);
  const currentTier = tierFor(currentQuarterSpend);
  const previousTier = data.openedOn > previousTierRange.from
    ? currentTier
    : tierFor(previousQuarterSpend);
  const tierDrop = TIER_RANK[previousTier] - TIER_RANK[currentTier];

  let revenueLevel: Level | null = null;
  let revenueChange: number | null = null;
  if (previousSpend.pence > 0) {
    const rawChange = (currentSpend.pence - previousSpend.pence) / previousSpend.pence;
    revenueChange = round(rawChange, 2);

    // Compare integer pence against the exact 90% and 70% boundaries. This
    // avoids floating-point edge cases at precisely -10% and -30%.
    const currentTimesTen = BigInt(currentSpend.pence) * 10n;
    const previousTimesNine = BigInt(previousSpend.pence) * 9n;
    const previousTimesSeven = BigInt(previousSpend.pence) * 7n;
    revenueLevel = currentTimesTen < previousTimesSeven
      ? "risk"
      : currentTimesTen < previousTimesNine
        ? "watch"
        : "ok";
  }

  const signals: Health["signals"] = {
    coverage: calculateCoverage(requiredProducts, currentSpend),
    cadence: calculateCadence(data, asOf),
    dropped: calculateDroppedProducts(previousSpend, currentSpend),
    revenue: {
      level: revenueLevel,
      currentPence: currentSpend.pence,
      previousPence: previousSpend.pence,
      change: revenueChange,
    },
    tier: {
      level: tierDrop > 0 ? "watch" : "ok",
      current: currentTier,
      previous: previousTier,
    },
  };

  const orderedSignals: [Level | null, Reason][] = [
    [signals.coverage.level, "LOW_COVERAGE"],
    [signals.cadence.level, "LATE_ORDER"],
    [signals.dropped.level, "DROPPED_PRODUCTS"],
    [signals.revenue.level, "REVENUE_DOWN"],
    [signals.tier.level, "TIER_DOWN"],
  ];
  const flaggedSignals = orderedSignals.filter(
    ([level]) => level === "watch" || level === "risk",
  );
  const worstLevel = flaggedSignals.some(([level]) => level === "risk")
    ? "risk"
    : flaggedSignals.length > 0
      ? "watch"
      : "ok";
  const status: Status = worstLevel === "risk"
    ? "at_risk"
    : worstLevel === "watch"
      ? "watch"
      : "healthy";

  return {
    ...ids,
    asOf,
    status,
    tier: currentTier,
    reasons: flaggedSignals.map(([, reason]) => reason),
    signals,
  };
}

const STATUS_ORDER: Record<Status, number> = {
  at_risk: 0,
  watch: 1,
  healthy: 2,
};

const TIER_ORDER: Record<Tier, number> = {
  gold: 0,
  silver: 1,
  bronze: 2,
};

/** Adil's exact worklist order: status, tier, previous 90-day net spend, account id. */
export function byPriority(first: Health, second: Health): number {
  return (
    STATUS_ORDER[first.status] - STATUS_ORDER[second.status] ||
    TIER_ORDER[first.tier] - TIER_ORDER[second.tier] ||
    second.signals.revenue.previousPence - first.signals.revenue.previousPence ||
    first.accountId - second.accountId
  );
}
