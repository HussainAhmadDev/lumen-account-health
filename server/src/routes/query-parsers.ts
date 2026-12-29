import type { HealthView } from "../../../shared/src/types.ts";
import { today } from "../dates.ts";
import { HttpError } from "../errors.ts";
import { isCalendarDate } from "../health/calc.ts";

export function parseAsOf(value: unknown): string {
  if (value === undefined) return today();
  if (!isCalendarDate(value)) throw new HttpError(400, "bad_date");
  return value;
}

export function parsePositiveInteger(
  value: unknown,
  fallback: number,
  maximum: number,
): number {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new HttpError(400, "bad_page");
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new HttpError(400, "bad_page");
  }

  return parsed;
}

/** Defaults existing callers to the morning snapshot for backwards compatibility. */
export function parseHealthView(value: unknown): HealthView {
  if (value === undefined || value === "morning") return "morning";
  if (value === "live") return "live";
  throw new HttpError(400, "bad_view");
}
