/** Helpers shared by the career admin pages. */

import type { HistoryEntry } from "@/lib/eten/career-admin";
import { AUDIT_ACTION_LABEL } from "@/lib/eten/audit-labels";

export function formatDay(iso: string | null): string {
  if (!iso) return "Not yet";
  return new Date(
    iso.length === 10 ? `${iso}T00:00:00Z` : iso,
  ).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function MigrationNotice() {
  return (
    <div className="bg-eten-panel border-eten-line rounded-2xl border p-6 text-sm">
      <p className="text-eten-ink font-semibold">
        Career Paths needs a database update
      </p>
      <p className="text-eten-ink-muted mt-1">
        Run <code>supabase/eten/76_career_foundation.sql</code> and then{" "}
        <code>supabase/eten/77_career_requirements_seed.sql</code> in the
        Supabase SQL editor.
      </p>
    </div>
  );
}

/** Change history for an area or role, from the audit log. */
export function HistoryList({ entries }: { entries: HistoryEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-eten-faint text-sm">No changes recorded yet.</p>;
  }
  return (
    <ol className="grid gap-2">
      {entries.map((e) => {
        const meta = e.metadata ?? {};
        const detail =
          typeof meta.label === "string"
            ? meta.label
            : typeof meta.from === "string" && typeof meta.to === "string"
              ? `${meta.from} to ${meta.to}`
              : typeof meta.version === "number"
                ? `version ${meta.version}`
                : typeof meta.title === "string"
                  ? meta.title
                  : null;
        return (
          <li
            key={e.id}
            className="flex flex-wrap items-baseline justify-between gap-2 text-sm"
          >
            <span className="text-eten-ink">
              {AUDIT_ACTION_LABEL[e.action] ?? e.action}
              {detail && (
                <span className="text-eten-ink-muted"> · {detail}</span>
              )}
            </span>
            <span className="text-eten-faint text-xs whitespace-nowrap">
              {e.actorName} · {formatDay(e.createdAt)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-eten-panel border-eten-line rounded-2xl border p-5">
      <h2 className="text-eten-ink text-sm font-bold">{title}</h2>
      {description && (
        <p className="text-eten-faint mt-0.5 text-xs">{description}</p>
      )}
      <div className="mt-4">{children}</div>
    </section>
  );
}
