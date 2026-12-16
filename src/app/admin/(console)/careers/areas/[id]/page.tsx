import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getCurrentManager } from "@/lib/supabase-server";
import { isOperations } from "@/lib/auth";
import {
  domainPublishProblems,
  isUuid,
  seniorityLabel,
  SENIORITY_LEVELS,
} from "@/lib/eten/career";
import {
  careerAdminReady,
  loadContentHistory,
  loadDomain,
  loadDomainPodIds,
  loadOwnerOptions,
  loadPodOptions,
  loadRequirements,
  loadRoles,
} from "@/lib/eten/career-admin";
import {
  AreaDetailsForm,
  NewRoleForm,
  StatusControl,
} from "../../career-editors";
import { StatusPill } from "../../status-pill";
import { HistoryList, MigrationNotice, Panel } from "../../shared";

export const metadata: Metadata = {
  title: "Career Area",
  robots: { index: false, follow: false },
};

export default async function CareerAreaPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const manager = await getCurrentManager();
  if (!manager) redirect("/admin/login");
  if (!(await isOperations())) redirect("/dashboard");

  const { id } = await params;
  if (!isUuid(id)) notFound();
  if (!(await careerAdminReady())) {
    return (
      <div className="mx-auto w-full max-w-[1180px] px-4 py-6 md:px-6">
        <MigrationNotice />
      </div>
    );
  }

  const domain = await loadDomain(id);
  if (!domain) notFound();

  const [roles, pods, owners, podIdsByDomain, history] = await Promise.all([
    loadRoles(id),
    loadPodOptions(),
    loadOwnerOptions(),
    loadDomainPodIds([id]),
    loadContentHistory(id),
  ]);
  const requirements = await loadRequirements(roles.map((r) => r.id));
  const reqCount = new Map<string, number>();
  for (const r of requirements)
    reqCount.set(r.roleId, (reqCount.get(r.roleId) ?? 0) + 1);

  const publishedRoles = roles.filter((r) => r.status === "published").length;
  const problems = domainPublishProblems({
    summary: domain.summary,
    publishedRoles,
  });

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 py-6 md:px-6">
      <Link
        href="/admin/careers"
        className="text-eten-ink-muted hover:text-eten-ink mb-4 inline-flex items-center gap-1 text-sm"
      >
        <ChevronLeft className="size-4" />
        Career Paths
      </Link>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-eten-ink text-2xl font-extrabold tracking-[-0.02em]">
              {domain.name}
            </h1>
            <StatusPill status={domain.status} />
          </div>
          <p className="text-eten-faint mt-1 text-xs">
            /{domain.slug} · {roles.length} role{roles.length === 1 ? "" : "s"}{" "}
            · {publishedRoles} published
          </p>
        </div>
        <StatusControl
          kind="area"
          id={domain.id}
          status={domain.status}
          problems={problems}
        />
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Panel title="Area details">
          <AreaDetailsForm
            area={domain}
            owners={owners}
            pods={pods.map((p) => ({ id: p.id, name: p.name }))}
            podIds={podIdsByDomain.get(id) ?? []}
          />
        </Panel>

        <div className="grid content-start gap-5">
          <Panel
            title="Roles"
            description="Grouped by seniority. Open a role to edit what it needs and where it leads."
          >
            {roles.length === 0 ? (
              <p className="text-eten-faint mb-4 text-sm">No roles yet.</p>
            ) : (
              <div className="mb-5 grid gap-4">
                {SENIORITY_LEVELS.map(({ level }) => {
                  const group = roles.filter((r) => r.seniority === level);
                  if (group.length === 0) return null;
                  return (
                    <div key={level}>
                      <p className="text-eten-faint mb-1.5 font-mono text-[10.5px] tracking-wider uppercase">
                        {seniorityLabel(level)}
                      </p>
                      <ul className="grid gap-1.5">
                        {group.map((r) => (
                          <li key={r.id}>
                            <Link
                              href={`/admin/careers/roles/${r.id}`}
                              className="border-eten-line-soft hover:bg-eten-hover group flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
                            >
                              <span className="min-w-0">
                                <span className="text-eten-ink block truncate text-sm font-semibold">
                                  {r.title}
                                </span>
                                <span className="text-eten-faint text-xs">
                                  v{r.version} · {reqCount.get(r.id) ?? 0} skill
                                  requirement
                                  {(reqCount.get(r.id) ?? 0) === 1 ? "" : "s"}
                                </span>
                              </span>
                              <span className="flex items-center gap-2">
                                <StatusPill status={r.status} />
                                <ChevronRight className="text-eten-faint size-4" />
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
            <NewRoleForm domainId={domain.id} />
          </Panel>

          <Panel title="History">
            <HistoryList entries={history} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
