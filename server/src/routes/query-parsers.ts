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
