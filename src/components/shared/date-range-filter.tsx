"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { RANGE_PRESETS, type RangeKey } from "@/lib/eten/date-range";

/**
 * Admin date-range picker: preset chips (all time, 1 week, 1 month,
 * 3 months) plus a custom from/to. The choice lives in the URL
 * (?range=…&from=…&to=…), so the server page re-reads its figures and the
 * view can be bookmarked. Navigation keeps the scroll position.
 */
export function DateRangeFilter({
  active,
  from,
  to,
  label = "Date range",
  keep,
}: {
  active: RangeKey;
  from: string | null;
  to: string | null;
  label?: string;
  /** Other URL parameters to keep when the range changes (e.g. a filter). */
  keep?: Record<string, string>;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [customOpen, setCustomOpen] = useState(active === "custom");
  const today = new Date().toISOString().slice(0, 10);
  const [fromValue, setFromValue] = useState(from ?? "");
  const [toValue, setToValue] = useState(to ?? today);

  const chip =
    "inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-semibold transition-colors";
  const on = "bg-eten-accent text-white";
  const off = "text-eten-ink-muted hover:text-eten-ink hover:bg-eten-hover";

  function presetHref(key: RangeKey): string {
    const qs = new URLSearchParams(keep);
    if (key !== "all") qs.set("range", key);
    const q = qs.toString();
    return q ? `${pathname}?${q}` : pathname;
  }

  function applyCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!fromValue && !toValue) return;
    const qs = new URLSearchParams({ ...keep, range: "custom" });
    if (fromValue) qs.set("from", fromValue);
    if (toValue) qs.set("to", toValue);
    router.push(`${pathname}?${qs.toString()}`, { scroll: false });
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div
        role="group"
        aria-label={label}
        className="border-eten-line bg-eten-panel flex flex-wrap items-center gap-1 rounded-xl border p-1"
      >
        {RANGE_PRESETS.map((p) => (
          <Link
            key={p.key}
            href={presetHref(p.key)}
            scroll={false}
            aria-current={active === p.key ? "true" : undefined}
            onClick={() => setCustomOpen(false)}
            className={`${chip} ${active === p.key ? on : off}`}
          >
            {p.label}
          </Link>
        ))}
        <button
          type="button"
          aria-expanded={customOpen}
          aria-pressed={active === "custom"}
          onClick={() => setCustomOpen((v) => !v)}
          className={`${chip} gap-1.5 ${active === "custom" ? on : off}`}
        >
          <CalendarDays className="size-4" strokeWidth={1.8} />
          Custom
        </button>
      </div>

      {customOpen && (
        <form
          onSubmit={applyCustom}
          className="border-eten-line bg-eten-panel flex flex-wrap items-end gap-2 rounded-xl border p-2"
        >
          <label className="text-eten-ink-muted flex flex-col gap-1 text-[12px] font-semibold">
            From
            <input
              type="date"
              value={fromValue}
              max={toValue || today}
              onChange={(e) => setFromValue(e.target.value)}
              required
              className="border-eten-line bg-eten-panel-hi text-eten-ink h-9 rounded-lg border px-2 text-[13px]"
            />
          </label>
          <label className="text-eten-ink-muted flex flex-col gap-1 text-[12px] font-semibold">
            To
            <input
              type="date"
              value={toValue}
              min={fromValue || undefined}
              max={today}
              onChange={(e) => setToValue(e.target.value)}
              required
              className="border-eten-line bg-eten-panel-hi text-eten-ink h-9 rounded-lg border px-2 text-[13px]"
            />
          </label>
          <button
            type="submit"
            className="bg-eten-accent h-9 rounded-lg px-3.5 text-[13px] font-bold text-white transition-opacity hover:opacity-90"
          >
            Apply
          </button>
        </form>
      )}
    </div>
  );
}
