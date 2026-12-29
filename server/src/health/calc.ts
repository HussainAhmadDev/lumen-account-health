const DAY_MS = 86_400_000;

export type Range = { from: string; to: string }; // inclusive calendar dates
export type HealthView = "live" | "morning";

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
}

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
const timeFormatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar date of a UTC timestamp where the salon is. */
export function localDate(timestamp: string, timeZone: string): string {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    formatters.set(timeZone, format);
  }
  return format.format(new Date(timestamp));
}

/** The local wall-clock time of a UTC timestamp where the salon is. */
export function localTime(timestamp: string, timeZone: string): string {
  let format = timeFormatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    timeFormatters.set(timeZone, format);
  }
  return format.format(new Date(timestamp));
}

/**
 * The morning health view is cut off at 06:00 in each salon's own timezone.
 * The cutoff is inclusive: an order placed at exactly 06:00 is included.
 */
export function isIncludedInHealthView(
  timestamp: string,
  timeZone: string,
  asOf: string,
  view: HealthView,
  now: Date = new Date(),
): boolean {
  const placedAt = new Date(timestamp);
  if (!Number.isFinite(placedAt.getTime()) || placedAt.getTime() > now.getTime()) return false;

  const date = localDate(timestamp, timeZone);
  if (date > asOf) return false;

  if (view === "morning") {
    // The 06:00 cutoff belongs only to the explicit 07:00 morning snapshot.
    const localClock = localTime(timestamp, timeZone);
    const atOrBeforeCutoff = localClock < "06:00:00" || (
      localClock === "06:00:00" && new Date(timestamp).getUTCMilliseconds() === 0
    );
    return date < asOf || atOrBeforeCutoff;
  }

  // Live requests have no daily cutoff. They include every eligible order
  // that has already been placed by request time.
  return true;
}

/** Backwards-compatible helper for direct tests of the morning boundary. */
export function isAtOrBeforeMorningCutoff(
  timestamp: string,
  timeZone: string,
  asOf: string,
): boolean {
  return isIncludedInHealthView(timestamp, timeZone, asOf, "morning");
}

/** Half away from zero. The nudge undoes binary error such as 1.005 * 100 = 100.4999... */
export function round(value: number, places: number): number {
  const factor = 10 ** places;
  const scaled = Math.abs(value) * factor;
  const result = (Math.sign(value) * Math.round(scaled * (1 + Number.EPSILON))) / factor;
  return result === 0 ? 0 : result;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Days in the range on which the salon was closed. */
export function closedDays(range: Range, closures: Range[]): number {
  let total = 0;
  for (const closure of closures) {
    const from = closure.from > range.from ? closure.from : range.from;
    const to = closure.to < range.to ? closure.to : range.to;
    if (from <= to) total += daysBetween(from, to) + 1;
  }
  return total;
}

/** Days on which every member was closed: a chain is shut only when none of its salons is trading. */
export function commonClosures(members: Range[][]): Range[] {
  if (members.length === 0) return [];

  return members.slice(1).reduce(
    (shared, own) => shared.flatMap((a) =>
      own.flatMap((b) => {
        const from = a.from > b.from ? a.from : b.from;
        const to = a.to < b.to ? a.to : b.to;
        return from <= to ? [{ from, to }] : [];
      }),
    ),
    members[0]!,
  );
}
