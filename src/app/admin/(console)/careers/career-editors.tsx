"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import {
  PROFICIENCY_LEVELS,
  SENIORITY_LEVELS,
  proficiencyLabel,
  type ContentStatus,
} from "@/lib/eten/career";
import {
  addTransition,
  createDomain,
  createRole,
  deleteRole,
  removeRequirement,
  removeTransition,
  saveRequirement,
  setDomainStatus,
  setRoleStatus,
  updateDomain,
  updateRole,
  type ActionResult,
} from "./actions";

const btn =
  "border-eten-line text-eten-ink hover:bg-eten-hover inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-semibold transition-colors disabled:opacity-50";
const primary =
  "bg-eten-accent hover:bg-eten-accent-press inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-bold text-white transition-colors disabled:opacity-50";
const field =
  "border-eten-line bg-eten-panel-hi text-eten-ink focus:border-eten-accent h-9 w-full rounded-lg border px-2.5 text-[13px] outline-none";
const area =
  "border-eten-line bg-eten-panel-hi text-eten-ink focus:border-eten-accent w-full rounded-lg border p-2.5 text-[13px] leading-relaxed outline-none";
const labelCls = "text-eten-ink-muted mb-1 block text-xs font-semibold";
const hint = "text-eten-faint mt-1 text-[11.5px]";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const run = (
    work: () => Promise<ActionResult>,
    after?: (res: Extract<ActionResult, { ok: true }>) => void,
  ) =>
    start(async () => {
      setError(null);
      setSaved(false);
      const res = await work();
      if (!res.ok) setError(res.error);
      else {
        setSaved(true);
        if (after) after(res);
        router.refresh();
      }
    });
  return { pending, error, saved, run };
}

function ErrorText({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="text-destructive mt-2 text-xs">
      {error}
    </p>
  ) : null;
}

function Spinner({ on }: { on: boolean }) {
  return on ? <Loader2 className="size-3.5 animate-spin" /> : null;
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/** Publish / move to draft / archive, with the reasons publishing is blocked. */
export function StatusControl({
  kind,
  id,
  status,
  problems,
}: {
  kind: "area" | "role";
  id: string;
  status: ContentStatus;
  problems: string[];
}) {
  const { pending, error, run } = useRun();
  const set = (next: ContentStatus) =>
    run(() =>
      kind === "area"
        ? setDomainStatus({ id, status: next })
        : setRoleStatus({ id, status: next }),
    );

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {status !== "draft" && (
          <button
            type="button"
            className={btn}
            disabled={pending}
            onClick={() => set("draft")}
          >
            Move to draft
          </button>
        )}
        {status !== "archived" && (
          <button
            type="button"
            className={btn}
            disabled={pending}
            onClick={() => set("archived")}
          >
            Archive
          </button>
        )}
        {status !== "published" && (
          <button
            type="button"
            className={primary}
            disabled={pending || problems.length > 0}
            onClick={() => set("published")}
            title={problems.length ? problems.join(" ") : undefined}
          >
            <Spinner on={pending} />
            Publish
          </button>
        )}
      </div>
      {status !== "published" && problems.length > 0 && (
        <ul className="text-eten-faint mt-1 text-right text-[11.5px]">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <ErrorText error={error} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Career areas
// ---------------------------------------------------------------------------

export function NewAreaForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const { pending, error, run } = useRun();
  return (
    <form
      className="flex flex-wrap items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => createDomain({ name }),
          (res) => res.id && router.push(`/admin/careers/areas/${res.id}`),
        );
      }}
    >
      <div className="min-w-[240px] flex-1">
        <label htmlFor="new-area" className="sr-only">
          New career area name
        </label>
        <input
          id="new-area"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Data Engineering & Analytics"
          maxLength={80}
          className={field}
        />
        <ErrorText error={error} />
      </div>
      <button
        type="submit"
        className={primary}
        disabled={pending || name.trim().length < 2}
      >
        <Spinner on={pending} />
        <Plus className="size-3.5" />
        New career area
      </button>
    </form>
  );
}

type Option = { id: string; name: string; note?: string };

function OwnerSelect({
  id,
  value,
  onChange,
  owners,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  owners: Option[];
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={field}
    >
      <option value="">No owner yet</option>
      {owners.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
          {o.note ? ` (${o.note})` : ""}
        </option>
      ))}
    </select>
  );
}

export function AreaDetailsForm({
  area: d,
  owners,
  pods,
  podIds,
}: {
  area: {
    id: string;
    name: string;
    summary: string | null;
    sort: number;
    ownerId: string | null;
    reviewedAt: string | null;
  };
  owners: Option[];
  pods: Option[];
  podIds: string[];
}) {
  const [name, setName] = useState(d.name);
  const [summary, setSummary] = useState(d.summary ?? "");
  const [sort, setSort] = useState(String(d.sort));
  const [ownerId, setOwnerId] = useState(d.ownerId ?? "");
  const [reviewedAt, setReviewedAt] = useState(d.reviewedAt ?? "");
  const [selected, setSelected] = useState<Set<string>>(new Set(podIds));
  const { pending, error, saved, run } = useRun();

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() =>
          updateDomain({
            id: d.id,
            name,
            summary,
            sort: Number.parseInt(sort, 10) || 0,
            ownerId,
            reviewedAt,
            podIds: [...selected],
          }),
        );
      }}
    >
      <div>
        <label htmlFor="area-name" className={labelCls}>
          Name
        </label>
        <input
          id="area-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          className={field}
        />
      </div>
      <div>
        <label htmlFor="area-summary" className={labelCls}>
          Summary
        </label>
        <textarea
          id="area-summary"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          rows={3}
          maxLength={600}
          className={area}
        />
        <p className={hint}>
          One or two sentences members see when browsing career areas.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="area-owner" className={labelCls}>
            Content owner
          </label>
          <OwnerSelect
            id="area-owner"
            value={ownerId}
            onChange={setOwnerId}
            owners={owners}
          />
        </div>
        <div>
          <label htmlFor="area-reviewed" className={labelCls}>
            Last reviewed
          </label>
          <input
            id="area-reviewed"
            type="date"
            value={reviewedAt}
            onChange={(e) => setReviewedAt(e.target.value)}
            className={field}
          />
        </div>
        <div>
          <label htmlFor="area-sort" className={labelCls}>
            Order
          </label>
          <input
            id="area-sort"
            type="number"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className={field}
          />
        </div>
      </div>
      <fieldset>
        <legend className={labelCls}>Related Pods</legend>
        <div className="flex flex-wrap gap-2">
          {pods.map((p) => {
            const on = selected.has(p.id);
            return (
              <label
                key={p.id}
                className={`inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${
                  on
                    ? "border-eten-accent bg-eten-accent-soft text-eten-ink"
                    : "border-eten-line text-eten-ink-muted hover:bg-eten-hover"
                }`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={on}
                  onChange={() => {
                    const next = new Set(selected);
                    if (on) next.delete(p.id);
                    else next.add(p.id);
                    setSelected(next);
                  }}
                />
                {p.name}
              </label>
            );
          })}
        </div>
        <p className={hint}>
          Used to suggest Pods to members and to list this area&apos;s skills
          first.
        </p>
      </fieldset>
      <div className="flex items-center gap-3">
        <button type="submit" className={primary} disabled={pending}>
          <Spinner on={pending} />
          Save area
        </button>
        {saved && !pending && (
          <span className="text-eten-verified text-xs font-medium">Saved</span>
        )}
      </div>
      <ErrorText error={error} />
    </form>
  );
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

export function NewRoleForm({ domainId }: { domainId: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [seniority, setSeniority] = useState("1");
  const { pending, error, run } = useRun();
  return (
    <form
      className="flex flex-wrap items-start gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () => createRole({ domainId, title, seniority: Number(seniority) }),
          (res) => res.id && router.push(`/admin/careers/roles/${res.id}`),
        );
      }}
    >
      <div className="min-w-[220px] flex-1">
        <label htmlFor="new-role" className="sr-only">
          New role title
        </label>
        <input
          id="new-role"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Role title, e.g. Cloud Support Associate"
          maxLength={100}
          className={field}
        />
        <ErrorText error={error} />
      </div>
      <label htmlFor="new-role-seniority" className="sr-only">
        Seniority
      </label>
      <select
        id="new-role-seniority"
        value={seniority}
        onChange={(e) => setSeniority(e.target.value)}
        className={`${field} w-auto`}
      >
        {SENIORITY_LEVELS.map((s) => (
          <option key={s.level} value={s.level}>
            {s.label}
          </option>
        ))}
      </select>
      <button
        type="submit"
        className={primary}
        disabled={pending || title.trim().length < 2}
      >
        <Spinner on={pending} />
        <Plus className="size-3.5" />
        Add role
      </button>
    </form>
  );
}

export function RoleDetailsForm({
  role,
  owners,
}: {
  role: {
    id: string;
    title: string;
    summary: string | null;
    seniority: number;
    responsibilities: string[];
    entryExpectations: string | null;
    evidenceExamples: string[];
    sort: number;
    ownerId: string | null;
    reviewedAt: string | null;
    status: ContentStatus;
  };
  owners: Option[];
}) {
  const [title, setTitle] = useState(role.title);
  const [summary, setSummary] = useState(role.summary ?? "");
  const [seniority, setSeniority] = useState(String(role.seniority));
  const [resp, setResp] = useState(role.responsibilities.join("\n"));
  const [entry, setEntry] = useState(role.entryExpectations ?? "");
  const [evidence, setEvidence] = useState(role.evidenceExamples.join("\n"));
  const [sort, setSort] = useState(String(role.sort));
  const [ownerId, setOwnerId] = useState(role.ownerId ?? "");
  const [reviewedAt, setReviewedAt] = useState(role.reviewedAt ?? "");
  const { pending, error, saved, run } = useRun();

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() =>
          updateRole({
            id: role.id,
            title,
            summary,
            seniority: Number(seniority),
            responsibilities: resp,
            entryExpectations: entry,
            evidenceExamples: evidence,
            sort: Number.parseInt(sort, 10) || 0,
            ownerId,
            reviewedAt,
          }),
        );
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
        <div>
          <label htmlFor="role-title" className={labelCls}>
            Title
          </label>
          <input
            id="role-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={100}
            className={field}
          />
        </div>
        <div>
          <label htmlFor="role-seniority" className={labelCls}>
            Seniority
          </label>
          <select
            id="role-seniority"
            value={seniority}
            onChange={(e) => setSeniority(e.target.value)}
            className={field}
          >
            {SENIORITY_LEVELS.map((s) => (
              <option key={s.level} value={s.level}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="role-summary" className={labelCls}>
          Summary
        </label>
        <textarea
          id="role-summary"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          rows={3}
          maxLength={1000}
          className={area}
        />
      </div>
      <div>
        <label htmlFor="role-resp" className={labelCls}>
          Responsibilities
        </label>
        <textarea
          id="role-resp"
          value={resp}
          onChange={(e) => setResp(e.target.value)}
          rows={5}
          className={area}
        />
        <p className={hint}>One per line, up to 12.</p>
      </div>
      <div>
        <label htmlFor="role-entry" className={labelCls}>
          Entry expectations
        </label>
        <textarea
          id="role-entry"
          value={entry}
          onChange={(e) => setEntry(e.target.value)}
          rows={2}
          maxLength={1000}
          className={area}
        />
        <p className={hint}>
          What someone usually has before stepping into this role.
        </p>
      </div>
      <div>
        <label htmlFor="role-evidence" className={labelCls}>
          Evidence examples
        </label>
        <textarea
          id="role-evidence"
          value={evidence}
          onChange={(e) => setEvidence(e.target.value)}
          rows={4}
          className={area}
        />
        <p className={hint}>
          Projects, certifications or work that would show readiness. One per
          line.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="role-owner" className={labelCls}>
            Content owner
          </label>
          <OwnerSelect
            id="role-owner"
            value={ownerId}
            onChange={setOwnerId}
            owners={owners}
          />
        </div>
        <div>
          <label htmlFor="role-reviewed" className={labelCls}>
            Last reviewed
          </label>
          <input
            id="role-reviewed"
            type="date"
            value={reviewedAt}
            onChange={(e) => setReviewedAt(e.target.value)}
            className={field}
          />
        </div>
        <div>
          <label htmlFor="role-sort" className={labelCls}>
            Order
          </label>
          <input
            id="role-sort"
            type="number"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className={field}
          />
        </div>
      </div>
      {role.status === "published" && (
        <p className="text-eten-faint text-xs">
          This role is live. Saving changes creates a new version members see
          straight away.
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" className={primary} disabled={pending}>
          <Spinner on={pending} />
          Save role
        </button>
        {saved && !pending && (
          <span className="text-eten-verified text-xs font-medium">Saved</span>
        )}
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function DeleteRoleButton({
  id,
  domainId,
}: {
  id: string;
  domainId: string;
}) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  return (
    <div>
      <button
        type="button"
        className={`${btn} text-destructive`}
        disabled={pending}
        onClick={() => {
          if (!window.confirm("Delete this draft role? This can't be undone."))
            return;
          run(
            () => deleteRole({ id }),
            () => router.push(`/admin/careers/areas/${domainId}`),
          );
        }}
      >
        <Trash2 className="size-3.5" />
        Delete draft role
      </button>
      <ErrorText error={error} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Requirements
// ---------------------------------------------------------------------------

export type SkillGroup = {
  podId: string;
  podName: string;
  skills: { id: string; name: string }[];
};

type Requirement = {
  id: string;
  label: string;
  requiredLevel: number;
  importance: "required" | "optional";
  skillIds: string[];
};

function SkillPicker({
  groups,
  selected,
  onToggle,
}: {
  groups: SkillGroup[];
  selected: Set<string>;
  onToggle: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return groups;
    return groups
      .map((g) => ({
        ...g,
        skills: g.podName.toLowerCase().includes(needle)
          ? g.skills
          : g.skills.filter((s) => s.name.toLowerCase().includes(needle)),
      }))
      .filter((g) => g.skills.length > 0);
  }, [groups, q]);

  return (
    <div className="border-eten-line rounded-lg border">
      <div className="border-eten-line-soft flex items-center gap-2 border-b px-2.5">
        <Search className="text-eten-faint size-3.5" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search skills or Pods"
          aria-label="Search skills"
          className="text-eten-ink h-9 w-full bg-transparent text-[13px] outline-none"
        />
      </div>
      <div className="max-h-64 overflow-y-auto p-2.5">
        {shown.length === 0 && (
          <p className="text-eten-faint p-2 text-xs">No skills match.</p>
        )}
        {shown.map((g) => (
          <div key={g.podId} className="mb-2.5 last:mb-0">
            <p className="text-eten-faint mb-1 font-mono text-[10.5px] tracking-wider uppercase">
              {g.podName}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {g.skills.map((s) => {
                const on = selected.has(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onToggle(s.id)}
                    className={`h-7 rounded-full border px-2.5 text-[12px] font-medium transition-colors ${
                      on
                        ? "border-eten-accent bg-eten-accent-soft text-eten-ink"
                        : "border-eten-line text-eten-ink-muted hover:bg-eten-hover"
                    }`}
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function RequirementForm({
  roleId,
  groups,
  initial,
  onDone,
}: {
  roleId: string;
  groups: SkillGroup[];
  initial?: Requirement;
  onDone: () => void;
}) {
  const [label, setLabel] = useState(initial?.label ?? "");
  const [level, setLevel] = useState(String(initial?.requiredLevel ?? 2));
  const [importance, setImportance] = useState<"required" | "optional">(
    initial?.importance ?? "required",
  );
  const [selected, setSelected] = useState<Set<string>>(
    new Set(initial?.skillIds ?? []),
  );
  const { pending, error, run } = useRun();
  const idp = initial?.id ?? "new";

  return (
    <form
      className="bg-eten-panel-hi/40 border-eten-line grid gap-3 rounded-xl border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveRequirement({
              roleId,
              requirementId: initial?.id,
              label,
              requiredLevel: Number(level),
              importance,
              skillIds: [...selected],
            }),
          onDone,
        );
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_170px_140px]">
        <div>
          <label htmlFor={`req-label-${idp}`} className={labelCls}>
            Requirement
          </label>
          <input
            id={`req-label-${idp}`}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Cloud networking"
            maxLength={80}
            className={field}
          />
        </div>
        <div>
          <label htmlFor={`req-level-${idp}`} className={labelCls}>
            Level needed
          </label>
          <select
            id={`req-level-${idp}`}
            value={level}
            onChange={(e) => setLevel(e.target.value)}
            className={field}
          >
            {PROFICIENCY_LEVELS.map((p) => (
              <option key={p.level} value={p.level}>
                {p.level} · {p.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`req-imp-${idp}`} className={labelCls}>
            Type
          </label>
          <select
            id={`req-imp-${idp}`}
            value={importance}
            onChange={(e) =>
              setImportance(
                e.target.value === "optional" ? "optional" : "required",
              )
            }
            className={field}
          >
            <option value="required">Required</option>
            <option value="optional">Nice to have</option>
          </select>
        </div>
      </div>
      <div>
        <p className={labelCls}>
          Met by any of these skills{" "}
          <span className="text-eten-faint font-normal">
            ({selected.size} chosen)
          </span>
        </p>
        <SkillPicker
          groups={groups}
          selected={selected}
          onToggle={(id) => {
            const next = new Set(selected);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            setSelected(next);
          }}
        />
      </div>
      <div className="flex items-center gap-2">
        <button
          type="submit"
          className={primary}
          disabled={pending || label.trim().length < 2 || selected.size === 0}
        >
          <Spinner on={pending} />
          {initial ? "Save requirement" : "Add requirement"}
        </button>
        <button
          type="button"
          className={btn}
          onClick={onDone}
          disabled={pending}
        >
          Cancel
        </button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}

export function RequirementEditor({
  roleId,
  requirements,
  groups,
  skillNames,
}: {
  roleId: string;
  requirements: Requirement[];
  groups: SkillGroup[];
  skillNames: Record<string, string>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const { pending, error, run } = useRun();

  return (
    <div className="grid gap-3">
      {requirements.length === 0 && editing !== "new" && (
        <p className="text-eten-faint text-sm">
          No skills listed yet. Add the first requirement below.
        </p>
      )}
      <ul className="grid gap-2">
        {requirements.map((r) =>
          editing === r.id ? (
            <li key={r.id}>
              <RequirementForm
                roleId={roleId}
                groups={groups}
                initial={r}
                onDone={() => setEditing(null)}
              />
            </li>
          ) : (
            <li
              key={r.id}
              className="border-eten-line-soft flex flex-wrap items-start justify-between gap-3 rounded-xl border p-3.5"
            >
              <div className="min-w-0">
                <p className="text-eten-ink text-sm font-semibold">
                  {r.label}
                  <span className="text-eten-ink-muted ml-2 text-xs font-medium">
                    Level {r.requiredLevel} ·{" "}
                    {proficiencyLabel(r.requiredLevel)}
                  </span>
                  {r.importance === "optional" && (
                    <span className="border-eten-line text-eten-faint ml-2 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold">
                      Nice to have
                    </span>
                  )}
                </p>
                <p className="text-eten-faint mt-1 text-xs">
                  Any of:{" "}
                  {r.skillIds.length
                    ? r.skillIds
                        .map((id) => skillNames[id] ?? "Removed skill")
                        .join(", ")
                    : "no skills linked"}
                </p>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  className={btn}
                  onClick={() => setEditing(r.id)}
                  disabled={pending}
                >
                  <Pencil className="size-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  className={btn}
                  aria-label={`Remove ${r.label}`}
                  disabled={pending}
                  onClick={() => {
                    if (!window.confirm(`Remove "${r.label}" from this role?`))
                      return;
                    run(() =>
                      removeRequirement({ roleId, requirementId: r.id }),
                    );
                  }}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </li>
          ),
        )}
      </ul>
      <ErrorText error={error} />
      {editing === "new" ? (
        <RequirementForm
          roleId={roleId}
          groups={groups}
          onDone={() => setEditing(null)}
        />
      ) : (
        <div>
          <button
            type="button"
            className={btn}
            onClick={() => setEditing("new")}
          >
            <Plus className="size-3.5" />
            Add requirement
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Where a role leads
// ---------------------------------------------------------------------------

export function TransitionEditor({
  roleId,
  next,
  options,
}: {
  roleId: string;
  next: {
    toRoleId: string;
    title: string;
    areaName: string;
    note: string | null;
  }[];
  options: { id: string; title: string; areaName: string }[];
}) {
  const [toRoleId, setToRoleId] = useState("");
  const [note, setNote] = useState("");
  const { pending, error, run } = useRun();
  const taken = new Set(next.map((n) => n.toRoleId));
  const available = options.filter((o) => o.id !== roleId && !taken.has(o.id));
  const areas = [...new Set(available.map((o) => o.areaName))];

  return (
    <div className="grid gap-3">
      {next.length === 0 ? (
        <p className="text-eten-faint text-sm">No next roles listed yet.</p>
      ) : (
        <ul className="grid gap-2">
          {next.map((n) => (
            <li
              key={n.toRoleId}
              className="border-eten-line-soft flex items-start justify-between gap-3 rounded-xl border p-3"
            >
              <div>
                <p className="text-eten-ink text-sm font-semibold">
                  {n.title}{" "}
                  <span className="text-eten-faint text-xs font-normal">
                    · {n.areaName}
                  </span>
                </p>
                {n.note && (
                  <p className="text-eten-ink-muted mt-0.5 text-xs">{n.note}</p>
                )}
              </div>
              <button
                type="button"
                className={btn}
                aria-label={`Remove route to ${n.title}`}
                disabled={pending}
                onClick={() =>
                  run(() =>
                    removeTransition({
                      fromRoleId: roleId,
                      toRoleId: n.toRoleId,
                    }),
                  )
                }
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-wrap items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => addTransition({ fromRoleId: roleId, toRoleId, note }),
            () => {
              setToRoleId("");
              setNote("");
            },
          );
        }}
      >
        <label htmlFor="next-role" className="sr-only">
          Next role
        </label>
        <select
          id="next-role"
          value={toRoleId}
          onChange={(e) => setToRoleId(e.target.value)}
          className={`${field} w-auto min-w-[220px]`}
        >
          <option value="">Choose a next role</option>
          {areas.map((a) => (
            <optgroup key={a} label={a}>
              {available
                .filter((o) => o.areaName === a)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <label htmlFor="next-note" className="sr-only">
          Note
        </label>
        <input
          id="next-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional note, e.g. With CI/CD and containers"
          maxLength={300}
          className={`${field} min-w-[220px] flex-1`}
        />
        <button
          type="submit"
          className={primary}
          disabled={pending || !toRoleId}
        >
          <Spinner on={pending} />
          <Plus className="size-3.5" />
          Add route
        </button>
      </form>
      <ErrorText error={error} />
    </div>
  );
}
