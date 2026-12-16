import type { ContentStatus } from "@/lib/eten/career";

const STYLE: Record<ContentStatus, string> = {
  draft: "border-eten-line text-eten-ink-muted bg-eten-panel-hi",
  published: "border-eten-verified/40 text-eten-verified bg-eten-verified/10",
  archived: "border-eten-line text-eten-faint bg-transparent line-through",
};

const LABEL: Record<ContentStatus, string> = {
  draft: "Draft",
  published: "Published",
  archived: "Archived",
};

/** Draft / Published / Archived badge for career content. */
export function StatusPill({ status }: { status: ContentStatus }) {
  return (
    <span
      className={`inline-flex h-6 items-center rounded-full border px-2.5 text-[11.5px] font-semibold ${STYLE[status]}`}
    >
      {LABEL[status]}
    </span>
  );
}
