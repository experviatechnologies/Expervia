/**
 * Date-range filter for admin dashboards, read from the URL so a filtered
 * view can be bookmarked or shared:
 *
 *   ?range=7d | 30d | 90d                  rolling window ending now
 *   ?range=custom&from=YYYY-MM-DD&to=YYYY-MM-DD   whole days, both inclusive
 *   (no range, or anything invalid)        all time
 *
 * Custom days are read as UTC calendar days.
 */

export type RangeKey = "all" | "7d" | "30d" | "90d" | "custom";

export type DateRange = {
  key: RangeKey;
  /** Inclusive start, or null for all time. */
  start: Date | null;
  /** Exclusive end, or null for all time (open-ended). */
  end: Date | null;
  /** Short human label, e.g. "Last 7 days" or "1 Nov – 30 Nov 2026". */
  label: string;
  /** The custom days as given (YYYY-MM-DD), so the inputs can be prefilled. */
  from: string | null;
  to: string | null;
};

export const RANGE_PRESETS: { key: RangeKey; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "7d", label: "1 week" },
  { key: "30d", label: "1 month" },
  { key: "90d", label: "3 months" },
];

const DAY_MS = 86_400_000;
const PRESET_DAYS: Record<"7d" | "30d" | "90d", number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};
const PRESET_LABEL: Record<"7d" | "30d" | "90d", string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 3 months",
};

function parseDay(value: string | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDay(d: Date, withYear: boolean): string {
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

const ALL: DateRange = {
  key: "all",
  start: null,
  end: null,
  label: "All time",
  from: null,
  to: null,
};

export function resolveDateRange(params: {
  range?: string;
  from?: string;
  to?: string;
}): DateRange {
  const { range } = params;

  if (range === "7d" || range === "30d" || range === "90d") {
    const end = new Date();
    return {
      key: range,
      start: new Date(end.getTime() - PRESET_DAYS[range] * DAY_MS),
      end: null,
      label: PRESET_LABEL[range],
      from: null,
      to: null,
    };
  }

  if (range === "custom") {
    let a = parseDay(params.from);
    let b = parseDay(params.to);
    if (!a && !b) return ALL;
    // One side missing: treat it as a single day.
    a ??= b;
    b ??= a;
    if (a!.getTime() > b!.getTime()) [a, b] = [b, a];
    const start = a!;
    const lastDay = b!;
    const sameYear = start.getUTCFullYear() === lastDay.getUTCFullYear();
    const label =
      start.getTime() === lastDay.getTime()
        ? formatDay(start, true)
        : `${formatDay(start, !sameYear)} – ${formatDay(lastDay, true)}`;
    return {
      key: "custom",
      start,
      end: new Date(lastDay.getTime() + DAY_MS),
      label,
      from: start.toISOString().slice(0, 10),
      to: lastDay.toISOString().slice(0, 10),
    };
  }

  return ALL;
}

/** True when the timestamp (ISO string or ms) falls inside the range. */
export function inRange(range: DateRange, value: string | number | null) {
  if (value === null) return false;
  const t = typeof value === "number" ? value : Date.parse(value);
  if (Number.isNaN(t)) return false;
  if (range.start && t < range.start.getTime()) return false;
  if (range.end && t >= range.end.getTime()) return false;
  return true;
}

/**
 * Apply the range to a Supabase query on a timestamp column. Generic over the
 * builder so the chained query keeps its type.
 */
export function applyRange<
  Q extends { gte(col: string, v: string): Q; lt(col: string, v: string): Q },
>(query: Q, range: DateRange, column = "created_at"): Q {
  let q = query;
  if (range.start) q = q.gte(column, range.start.toISOString());
  if (range.end) q = q.lt(column, range.end.toISOString());
  return q;
}
