import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase";
import {
  toProficiencyLevel,
  type ContentStatus,
  type ProficiencyLevel,
} from "./career";

/**
 * Reads for the career content admin (/admin/careers, TI-2). Callers must have
 * checked the operations role first: these use service_role.
 */

export type DomainRow = {
  id: string;
  slug: string;
  name: string;
  summary: string | null;
  status: ContentStatus;
  sort: number;
  ownerId: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
};

export type RoleRow = {
  id: string;
  domainId: string;
  slug: string;
  title: string;
  summary: string | null;
  seniority: number;
  responsibilities: string[];
  entryExpectations: string | null;
  evidenceExamples: string[];
  status: ContentStatus;
  version: number;
  sort: number;
  ownerId: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  updatedAt: string;
};

export type RequirementRow = {
  id: string;
  roleId: string;
  label: string;
  requiredLevel: ProficiencyLevel;
  importance: "required" | "optional";
  sort: number;
  skillIds: string[];
};

export type SkillOption = { id: string; name: string; podId: string };
export type PodOption = { id: string; name: string; slug: string };
export type OwnerOption = { id: string; name: string; note: string };

const DOMAIN_COLS =
  "id, slug, name, summary, status, sort, owner_id, reviewed_at, published_at, updated_at";
const ROLE_COLS =
  "id, domain_id, slug, title, summary, seniority, responsibilities, entry_expectations, evidence_examples, status, version, sort, owner_id, reviewed_at, published_at, updated_at";

type Raw = Record<string, unknown>;

export function toDomain(r: Raw): DomainRow {
  return {
    id: r.id as string,
    slug: r.slug as string,
    name: r.name as string,
    summary: (r.summary as string | null) ?? null,
    status: r.status as ContentStatus,
    sort: (r.sort as number) ?? 0,
    ownerId: (r.owner_id as string | null) ?? null,
    reviewedAt: (r.reviewed_at as string | null) ?? null,
    publishedAt: (r.published_at as string | null) ?? null,
    updatedAt: r.updated_at as string,
  };
}

export function toRole(r: Raw): RoleRow {
  return {
    id: r.id as string,
    domainId: r.domain_id as string,
    slug: r.slug as string,
    title: r.title as string,
    summary: (r.summary as string | null) ?? null,
    seniority: (r.seniority as number) ?? 1,
    responsibilities: (r.responsibilities as string[] | null) ?? [],
    entryExpectations: (r.entry_expectations as string | null) ?? null,
    evidenceExamples: (r.evidence_examples as string[] | null) ?? [],
    status: r.status as ContentStatus,
    version: (r.version as number) ?? 1,
    sort: (r.sort as number) ?? 0,
    ownerId: (r.owner_id as string | null) ?? null,
    reviewedAt: (r.reviewed_at as string | null) ?? null,
    publishedAt: (r.published_at as string | null) ?? null,
    updatedAt: r.updated_at as string,
  };
}

/**
 * True when migrations 76 AND 77 have been run (77 adds the requirements
 * tables the admin needs).
 */
export async function careerAdminReady(): Promise<boolean> {
  const { error } = await getSupabaseAdmin()
    .from("career_role_requirements")
    .select("id", { head: true, count: "exact" })
    .limit(1);
  return !error;
}

export async function loadDomains(): Promise<DomainRow[]> {
  const { data } = await getSupabaseAdmin()
    .from("career_domains")
    .select(DOMAIN_COLS)
    .order("sort")
    .order("name");
  return (data ?? []).map(toDomain);
}

export async function loadDomain(id: string): Promise<DomainRow | null> {
  const { data } = await getSupabaseAdmin()
    .from("career_domains")
    .select(DOMAIN_COLS)
    .eq("id", id)
    .maybeSingle();
  return data ? toDomain(data) : null;
}

export async function loadRoles(domainId?: string): Promise<RoleRow[]> {
  let q = getSupabaseAdmin().from("career_roles").select(ROLE_COLS);
  if (domainId) q = q.eq("domain_id", domainId);
  const { data } = await q.order("seniority").order("sort").order("title");
  return (data ?? []).map(toRole);
}

export async function loadRole(id: string): Promise<RoleRow | null> {
  const { data } = await getSupabaseAdmin()
    .from("career_roles")
    .select(ROLE_COLS)
    .eq("id", id)
    .maybeSingle();
  return data ? toRole(data) : null;
}

export async function loadRequirements(
  roleIds: string[],
): Promise<RequirementRow[]> {
  if (roleIds.length === 0) return [];
  const admin = getSupabaseAdmin();
  const { data: reqs } = await admin
    .from("career_role_requirements")
    .select("id, role_id, label, required_level, importance, sort")
    .in("role_id", roleIds)
    .order("sort")
    .order("label");
  const ids = (reqs ?? []).map((r) => r.id as string);
  const { data: links } = ids.length
    ? await admin
        .from("career_requirement_skills")
        .select("requirement_id, skill_id")
        .in("requirement_id", ids)
    : { data: [] as { requirement_id: string; skill_id: string }[] };
  const skillsByReq = new Map<string, string[]>();
  for (const l of links ?? []) {
    const list = skillsByReq.get(l.requirement_id) ?? [];
    list.push(l.skill_id);
    skillsByReq.set(l.requirement_id, list);
  }
  return (reqs ?? []).map((r) => ({
    id: r.id as string,
    roleId: r.role_id as string,
    label: r.label as string,
    requiredLevel: toProficiencyLevel(r.required_level) ?? 1,
    importance: r.importance === "optional" ? "optional" : "required",
    sort: (r.sort as number) ?? 0,
    skillIds: skillsByReq.get(r.id as string) ?? [],
  }));
}

export async function loadPodOptions(): Promise<PodOption[]> {
  const { data } = await getSupabaseAdmin()
    .from("pods")
    .select("id, name, slug, is_main")
    .eq("is_main", false)
    .order("name");
  return (data ?? []).map((p) => ({ id: p.id, name: p.name, slug: p.slug }));
}

export async function loadSkillOptions(): Promise<SkillOption[]> {
  const { data } = await getSupabaseAdmin()
    .from("skills")
    .select("id, name, pod_id, is_active")
    .eq("is_active", true)
    .order("sort", { ascending: true, nullsFirst: false })
    .order("name");
  return (data ?? []).map((s) => ({ id: s.id, name: s.name, podId: s.pod_id }));
}

export async function loadDomainPodIds(domainIds: string[]) {
  if (domainIds.length === 0) return new Map<string, string[]>();
  const { data } = await getSupabaseAdmin()
    .from("career_domain_pods")
    .select("domain_id, pod_id")
    .in("domain_id", domainIds);
  const map = new Map<string, string[]>();
  for (const r of data ?? []) {
    const list = map.get(r.domain_id) ?? [];
    list.push(r.pod_id);
    map.set(r.domain_id, list);
  }
  return map;
}

/**
 * People who can own career content: operations staff and Pod Leaders
 * (lead or co-lead), the likely subject-matter reviewers.
 */
export async function loadOwnerOptions(): Promise<OwnerOption[]> {
  const admin = getSupabaseAdmin();
  const [{ data: staff }, { data: leads }] = await Promise.all([
    admin.from("members").select("id").eq("role", "operations"),
    admin
      .from("pod_memberships")
      .select("member_id, role_in_pod, pods(name)")
      .in("role_in_pod", ["lead", "co_lead"]),
  ]);
  const notes = new Map<string, string[]>();
  for (const s of staff ?? []) notes.set(s.id, ["ETEN staff"]);
  for (const l of leads ?? []) {
    const pod = (l.pods as unknown as { name: string } | null)?.name;
    const list = notes.get(l.member_id) ?? [];
    if (pod) list.push(`${pod} leader`);
    notes.set(l.member_id, list);
  }
  const ids = [...notes.keys()];
  if (ids.length === 0) return [];
  const { data: profiles } = await admin
    .from("profiles")
    .select("member_id, full_name")
    .in("member_id", ids);
  const nameById = new Map(
    (profiles ?? []).map((p) => [p.member_id, p.full_name as string | null]),
  );
  return ids
    .map((id) => ({
      id,
      name: nameById.get(id)?.trim() || "Unnamed member",
      note: (notes.get(id) ?? []).join(", "),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type HistoryEntry = {
  id: string;
  action: string;
  actorName: string;
  createdAt: string;
  metadata: Record<string, unknown> | null;
};

/** Audit entries for one career area or role, newest first. */
export async function loadContentHistory(
  targetId: string,
  limit = 25,
): Promise<HistoryEntry[]> {
  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from("audit_log")
    .select("id, action, actor_id, created_at, metadata")
    .eq("target_id", targetId)
    .like("action", "career.%")
    .order("created_at", { ascending: false })
    .limit(limit);
  const actorIds = [
    ...new Set((data ?? []).map((r) => r.actor_id).filter(Boolean)),
  ] as string[];
  const { data: profiles } = actorIds.length
    ? await admin
        .from("profiles")
        .select("member_id, full_name")
        .in("member_id", actorIds)
    : { data: [] as { member_id: string; full_name: string | null }[] };
  const nameById = new Map(
    (profiles ?? []).map((p) => [p.member_id, p.full_name]),
  );
  return (data ?? []).map((r) => ({
    id: r.id as string,
    action: r.action as string,
    actorName: (r.actor_id && nameById.get(r.actor_id)) || "Staff",
    createdAt: r.created_at as string,
    metadata: (r.metadata as Record<string, unknown> | null) ?? null,
  }));
}
