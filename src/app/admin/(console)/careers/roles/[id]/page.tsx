import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { getCurrentManager } from "@/lib/supabase-server";
import { isOperations } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { isUuid, rolePublishProblems, seniorityLabel } from "@/lib/eten/career";
import {
  careerAdminReady,
  loadContentHistory,
  loadDomain,
  loadDomainPodIds,
  loadDomains,
  loadOwnerOptions,
  loadPodOptions,
  loadRequirements,
  loadRole,
  loadRoles,
  loadSkillOptions,
} from "@/lib/eten/career-admin";
import {
  DeleteRoleButton,
  RequirementEditor,
  RoleDetailsForm,
  StatusControl,
  TransitionEditor,
  type SkillGroup,
} from "../../career-editors";
import { StatusPill } from "../../status-pill";
import { formatDay, HistoryList, MigrationNotice, Panel } from "../../shared";

export const metadata: Metadata = {
  title: "Career Role",
  robots: { index: false, follow: false },
};

export default async function CareerRolePage({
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

  const role = await loadRole(id);
  if (!role) notFound();

  const admin = getSupabaseAdmin();
  const [
    domain,
    requirements,
    skills,
    pods,
    owners,
    allRoles,
    domains,
    podIdsByDomain,
    history,
    { data: outRows },
    { data: inRows },
  ] = await Promise.all([
    loadDomain(role.domainId),
    loadRequirements([id]),
    loadSkillOptions(),
    loadPodOptions(),
    loadOwnerOptions(),
    loadRoles(),
    loadDomains(),
    loadDomainPodIds([role.domainId]),
    loadContentHistory(id),
    admin
      .from("career_role_transitions")
      .select("to_role_id, note")
      .eq("from_role_id", id),
    admin
      .from("career_role_transitions")
      .select("from_role_id")
      .eq("to_role_id", id),
  ]);
  if (!domain) notFound();

  // Skills grouped by Pod, this area's Pods first.
  const areaPods = new Set(podIdsByDomain.get(role.domainId) ?? []);
  const orderedPods = [
    ...pods.filter((p) => areaPods.has(p.id)),
    ...pods.filter((p) => !areaPods.has(p.id)),
  ];
  const groups: SkillGroup[] = orderedPods
    .map((p) => ({
      podId: p.id,
      podName: p.name,
      skills: skills
        .filter((s) => s.podId === p.id)
        .map((s) => ({ id: s.id, name: s.name })),
    }))
    .filter((g) => g.skills.length > 0);
  const skillNames = Object.fromEntries(skills.map((s) => [s.id, s.name]));

  const areaName = new Map(domains.map((d) => [d.id, d.name]));
  const roleById = new Map(allRoles.map((r) => [r.id, r]));
  const next = (outRows ?? [])
    .map((t) => {
      const r = roleById.get(t.to_role_id as string);
      return r
        ? {
            toRoleId: r.id,
            title: r.title,
            areaName: areaName.get(r.domainId) ?? "",
            note: (t.note as string | null) ?? null,
          }
        : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const from = (inRows ?? [])
    .map((t) => roleById.get(t.from_role_id as string))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));
  const options = allRoles
    .filter((r) => r.status !== "archived")
    .map((r) => ({
      id: r.id,
      title: r.title,
      areaName: areaName.get(r.domainId) ?? "",
    }));

  const problems = rolePublishProblems({
    summary: role.summary,
    responsibilities: role.responsibilities,
    requirements: requirements.map((r) => ({
      importance: r.importance,
      skillCount: r.skillIds.length,
    })),
  });

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 py-6 md:px-6">
      <nav
        className="text-eten-ink-muted mb-4 flex items-center gap-1 text-sm"
        aria-label="Breadcrumb"
      >
        <ChevronLeft className="size-4" />
        <Link href="/admin/careers" className="hover:text-eten-ink">
          Career Paths
        </Link>
        <span className="text-eten-faint">/</span>
        <Link
          href={`/admin/careers/areas/${domain.id}`}
          className="hover:text-eten-ink"
        >
          {domain.name}
        </Link>
      </nav>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-eten-ink text-2xl font-extrabold tracking-[-0.02em]">
              {role.title}
            </h1>
            <StatusPill status={role.status} />
          </div>
          <p className="text-eten-faint mt-1 text-xs">
            {seniorityLabel(role.seniority)} · version {role.version} · /
            {role.slug} · reviewed {formatDay(role.reviewedAt)}
            {domain.status !== "published" && role.status === "published" && (
              <> · members won&apos;t see it until {domain.name} is published</>
            )}
          </p>
        </div>
        <StatusControl
          kind="role"
          id={role.id}
          status={role.status}
          problems={problems}
        />
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="grid content-start gap-5">
          <Panel title="Role details">
            <RoleDetailsForm role={role} owners={owners} />
          </Panel>
          {!role.publishedAt && (
            <DeleteRoleButton id={role.id} domainId={role.domainId} />
          )}
        </div>

        <div className="grid content-start gap-5">
          <Panel
            title="Skills this role needs"
            description="Each requirement is met by any one of its linked skills, so members on Azure, AWS or Google Cloud are all covered."
          >
            <RequirementEditor
              roleId={role.id}
              requirements={requirements}
              groups={groups}
              skillNames={skillNames}
            />
          </Panel>

          <Panel
            title="Where this role leads"
            description="Next roles members can grow into. Several routes are fine."
          >
            <TransitionEditor roleId={role.id} next={next} options={options} />
            {from.length > 0 && (
              <p className="text-eten-faint mt-4 text-xs">
                Members reach this role from:{" "}
                {from.map((r) => r.title).join(", ")}
              </p>
            )}
          </Panel>

          <Panel title="History">
            <HistoryList entries={history} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
