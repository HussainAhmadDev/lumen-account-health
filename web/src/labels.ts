import type { Level, Reason, Status } from "../../shared/src/types.ts";

export const STATUS_LABEL: Record<Status, string> = { at_risk: "At risk", watch: "Watch", healthy: "Healthy" };
export const LEVEL_LABEL: Record<Level, string> = { ok: "OK", watch: "Watch", risk: "Risk" };
export const REASON_LABEL: Record<Reason, string> = {
  LOW_COVERAGE: "Buying elsewhere",
  LATE_ORDER: "Order overdue",
  DROPPED_PRODUCTS: "Dropped products",
  REVENUE_DOWN: "Spend down",
  TIER_DOWN: "Tier slipped",
};
