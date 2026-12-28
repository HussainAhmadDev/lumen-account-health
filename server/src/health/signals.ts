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

    result.pence += line.pence;

    const productId = currentProduct(line.productId, products);
    if (productId === null) continue;

    const previousQuantity = result.quantityByProduct.get(productId) ?? 0;
    result.quantityByProduct.set(productId, previousQuantity + line.qty);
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

  const lastOrderDate = orderDates.at(-1);
  if (lastOrderDate === undefined) {
    return {
      level: null,
      daysSinceLastOrder: null,
      usualGapDays: null,
    };
  }

  const openDaysBetween = (from: string, to: string) =>
    daysBetween(from, to) - closedDays(
      { from: addDays(from, 1), to },
      data.closures,
    );

  const daysSinceLastOrder = daysBetween(lastOrderDate, asOf);
  if (orderDates.length < RULES.cadence.minOrderDays) {
    return {
      level: null,
      daysSinceLastOrder,
      usualGapDays: null,
    };
  }

  const historicalGaps = orderDates
    .slice(1)
    .map((date, index) => openDaysBetween(orderDates[index]!, date));
  const usualGap = median(historicalGaps);
  const salonIsCurrentlyClosed = data.closures.some(
    (closure) => closure.from <= asOf && asOf <= closure.to,
  );
  const lateness = salonIsCurrentlyClosed || usualGap <= 0
    ? 0
    : openDaysBetween(lastOrderDate, asOf) / usualGap;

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
  data: SalonData,
  currentSpend: SpendWindow,
  currentWindowStart: string,
  asOf: string,
  products: Map<number, ProductInfo>,
): Health["signals"]["dropped"] {
  const activeTreatments = data.treatments.filter(
    (treatment) =>
      treatment.addedOn <= asOf &&
      (treatment.removedOn === null || treatment.removedOn > asOf),
  );
  const retiredTreatments = data.treatments.filter(
    (treatment) => treatment.removedOn !== null && treatment.removedOn <= asOf,
  );

  const activeMenuProducts = getCurrentMenuProducts(activeTreatments, products);
  const retiredMenuProducts = getCurrentMenuProducts(retiredTreatments, products);
  const earlierPurchases = new Map<number, { quantity: number; orderDates: Set<string> }>();

  for (const line of data.lines) {
    if (line.date >= currentWindowStart) continue;

    const productId = currentProduct(line.productId, products);
    if (productId === null) continue;

    const purchase = earlierPurchases.get(productId) ?? {
      quantity: 0,
      orderDates: new Set<string>(),
    };
    purchase.quantity += line.qty;
    if (line.kind === "sale") purchase.orderDates.add(line.date);
    earlierPurchases.set(productId, purchase);
  }

  // Retired-treatment-only products are not counted as lost sales.
  const droppedProductIds = sortProductIds(
    [...earlierPurchases]
      .filter(([, purchase]) =>
        purchase.quantity > 0 &&
        purchase.orderDates.size >= RULES.dropped.minEarlierOrderDays,
      )
      .map(([productId]) => productId)
      .filter((productId) =>
        (currentSpend.quantityByProduct.get(productId) ?? 0) <= 0 &&
        (activeMenuProducts.has(productId) || !retiredMenuProducts.has(productId)),
      ),
  );

  const level: Level = droppedProductIds.length === 0
    ? "ok"
    : droppedProductIds.length < RULES.dropped.riskFrom
      ? "watch"
      : "risk";

  return {
    level,
    products: droppedProductIds,
  };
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

  // A salon opened during the previous period has no full comparison period yet.
  const hasComparableHistory = data.openedOn <= previousRange.from;
  const activeTreatments = data.treatments.filter(
    (treatment) =>
      treatment.addedOn <= asOf &&
      (treatment.removedOn === null || treatment.removedOn > asOf),
  );
  const requiredProducts = getCurrentMenuProducts(activeTreatments, products);

  const currentOpenDays = windowDays - closedDays(currentRange, data.closures);
  const previousOpenDays = windowDays - closedDays(previousRange, data.closures);

  let revenueLevel: Level | null = null;
  let revenueChange: number | null = null;

  if (hasComparableHistory && previousSpend.pence > 0) {
    revenueChange = round(
      (currentSpend.pence - previousSpend.pence) / previousSpend.pence,
      2,
    );

    if (currentOpenDays > 0 && previousOpenDays > 0) {
      // Compare spend per open day so a closure is not mistaken for lost business.
      // Cross multiplication avoids floating-point boundary errors at exact thresholds.
      const changePerOpenDay = (
        currentSpend.pence * previousOpenDays -
        previousSpend.pence * currentOpenDays
      ) / (previousSpend.pence * currentOpenDays);

      revenueLevel = changePerOpenDay <= RULES.revenue.riskAtOrBelow
        ? "risk"
        : changePerOpenDay <= RULES.revenue.watchAtOrBelow
          ? "watch"
          : "ok";
    }
  }

  const currentTier = tierFor(currentSpend.pence);
  const previousTier = hasComparableHistory
    ? tierFor(previousSpend.pence)
    : currentTier;
  const tierDrop = TIER_RANK[previousTier] - TIER_RANK[currentTier];

  const signals: Health["signals"] = {
    coverage: calculateCoverage(requiredProducts, currentSpend),
    cadence: calculateCadence(data, asOf),
    dropped: calculateDroppedProducts(
      data,
      currentSpend,
      currentRange.from,
      asOf,
      products,
    ),
    revenue: {
      level: revenueLevel,
      currentPence: currentSpend.pence,
      previousPence: previousSpend.pence,
      change: revenueChange,
    },
    tier: {
      level: tierDrop >= 2 ? "risk" : tierDrop === 1 ? "watch" : "ok",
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
  const hasRisk = flaggedSignals.some(([level]) => level === "risk");
  const status: Status = hasRisk
    ? "at_risk"
    : flaggedSignals.length > 0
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

/** Sorts accounts worst-first, using signal severity and revenue as tie-breakers. */
export function byPriority(first: Health, second: Health): number {
  const riskCount = (health: Health) =>
    Object.values(health.signals).filter((signal) => signal.level === "risk").length;
  const revenueAtStake = (health: Health) =>
    Math.max(health.signals.revenue.currentPence, health.signals.revenue.previousPence);

  return (
    STATUS_ORDER[first.status] - STATUS_ORDER[second.status] ||
    riskCount(second) - riskCount(first) ||
    second.reasons.length - first.reasons.length ||
    revenueAtStake(second) - revenueAtStake(first) ||
    first.accountId - second.accountId
  );
}
