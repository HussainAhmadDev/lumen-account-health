const DAY_MS = 86_400_000;

export type Range = { from: string; to: string }; // inclusive calendar dates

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

/** The calendar date of a UTC timestamp where the salon is. */
export function localDate(timestamp: string, timeZone: string): string {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    formatters.set(timeZone, format);
  }
  return format.format(new Date(timestamp));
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
  return members.reduce((shared, own) =>
    shared.flatMap((a) =>
      own.flatMap((b) => {
        const from = a.from > b.from ? a.from : b.from;
        const to = a.to < b.to ? a.to : b.to;
        return from <= to ? [{ from, to }] : [];
      }),
    ),
  );
}
