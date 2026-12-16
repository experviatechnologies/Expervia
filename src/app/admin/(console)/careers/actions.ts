"use server";

import { revalidatePath } from "next/cache";
import { getCurrentMember } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { writeAudit } from "@/lib/eten/audit";
import {
  careerSlug,
  domainPublishProblems,
  isContentStatus,
  isUuid,
  linesToList,
  rolePublishProblems,
  toProficiencyLevel,
  toReviewDate,
  type ContentStatus,
} from "@/lib/eten/career";
import { loadOwnerOptions } from "@/lib/eten/career-admin";

/**
 * Career content admin (TI-2). Every action re-checks the operations role:
 * the proxy gates /admin, but Server Functions are reachable by direct POST.
 * All writes use service_role (the career tables are server-only) and every
 * change is written to the audit log, which doubles as version history.
 */

export type ActionResult =
  | { ok: true; id?: string }
  | { ok: false; error: string };

const fail = (error: string): ActionResult => ({ ok: false, error });

async function requireOps(): Promise<string | null> {
  const member = await getCurrentMember();
  return member?.role === "operations" ? member.id : null;
}

const NO_ACCESS = "You don't have permission to manage career content.";

function revalidateCareers() {
  revalidatePath("/admin/careers", "layout");
}

function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

async function validOwner(ownerId: unknown): Promise<string | null | false> {
  if (ownerId === "" || ownerId === null || ownerId === undefined) return null;
  if (!isUuid(ownerId)) return false;
  const owners = await loadOwnerOptions();
  return owners.some((o) => o.id === ownerId) ? ownerId : false;
}

/** A slug based on the name that no other row in `table` uses yet. */
async function freeSlug(
  table: "career_domains" | "career_roles",
  name: string,
  max: number,
): Promise<string | null> {
  const base = careerSlug(name, max - 3);
  if (base.length < 2) return null;
  const { data } = await getSupabaseAdmin()
    .from(table)
    .select("slug")
    .like("slug", `${base}%`);
  const taken = new Set((data ?? []).map((r) => r.slug as string));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 100; n++) {
    if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  }
  return null;
}

/** Published content changed: bump the role's version (history in audit). */
async function bumpIfPublished(roleId: string): Promise<void> {
  const admin = getSupabaseAdmin();
  const { data } = await admin
    .from("career_roles")
    .select("status, version")
    .eq("id", roleId)
    .maybeSingle();
  if (data?.status === "published") {
    await admin
      .from("career_roles")
      .update({ version: (data.version as number) + 1 })
      .eq("id", roleId);
  }
}

// ---------------------------------------------------------------------------
// Career areas
// ---------------------------------------------------------------------------

export async function createDomain(input: {
  name: string;
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);

  const name = cleanText(input.name, 80);
  if (!name || name.length < 2)
    return fail("Enter a name (at least 2 characters).");
  const slug = await freeSlug("career_domains", name, 48);
  if (!slug) return fail("That name can't be used. Try letters and numbers.");

  const { data: last } = await getSupabaseAdmin()
    .from("career_domains")
    .select("sort")
    .order("sort", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await getSupabaseAdmin()
    .from("career_domains")
    .insert({ name, slug, sort: ((last?.sort as number) ?? 0) + 1 })
    .select("id")
    .single();
  if (error || !data)
    return fail("Couldn't create the career area. Please try again.");

  await writeAudit({
    actorId,
    action: "career.area_created",
    targetType: "career_domain",
    targetId: data.id,
    metadata: { name },
  });
  revalidateCareers();
  return { ok: true, id: data.id };
}

export async function updateDomain(input: {
  id: string;
  name: string;
  summary: string;
  sort: number;
  ownerId: string;
  reviewedAt: string;
  podIds: string[];
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.id)) return fail("Missing career area.");

  const name = cleanText(input.name, 80);
  if (!name || name.length < 2)
    return fail("Enter a name (at least 2 characters).");
  const summary = cleanText(input.summary, 600);
  const owner = await validOwner(input.ownerId);
  if (owner === false) return fail("Choose an owner from the list.");
  const reviewedAt = input.reviewedAt ? toReviewDate(input.reviewedAt) : null;
  if (input.reviewedAt && !reviewedAt)
    return fail("The review date must be a real date, not in the future.");
  const sort = Number.isInteger(input.sort) ? input.sort : 0;
  const podIds = [...new Set((input.podIds ?? []).filter(isUuid))].slice(0, 20);

  const admin = getSupabaseAdmin();
  const { error } = await admin
    .from("career_domains")
    .update({ name, summary, sort, owner_id: owner, reviewed_at: reviewedAt })
    .eq("id", input.id);
  if (error) return fail("Couldn't save the career area. Please try again.");

  const { data: current } = await admin
    .from("career_domain_pods")
    .select("pod_id")
    .eq("domain_id", input.id);
  const have = new Set((current ?? []).map((r) => r.pod_id as string));
  const want = new Set(podIds);
  const toAdd = podIds.filter((p) => !have.has(p));
  const toRemove = [...have].filter((p) => !want.has(p));
  if (toAdd.length) {
    const { error: addError } = await admin
      .from("career_domain_pods")
      .insert(toAdd.map((pod_id) => ({ domain_id: input.id, pod_id })));
    if (addError)
      return fail("Saved, but linking Pods failed. Please try again.");
  }
  if (toRemove.length) {
    await admin
      .from("career_domain_pods")
      .delete()
      .eq("domain_id", input.id)
      .in("pod_id", toRemove);
  }

  await writeAudit({
    actorId,
    action: "career.area_updated",
    targetType: "career_domain",
    targetId: input.id,
    metadata: { name, pods_added: toAdd.length, pods_removed: toRemove.length },
  });
  revalidateCareers();
  return { ok: true };
}

export async function setDomainStatus(input: {
  id: string;
  status: ContentStatus;
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.id) || !isContentStatus(input.status))
    return fail("Missing career area.");

  const admin = getSupabaseAdmin();
  const { data: domain } = await admin
    .from("career_domains")
    .select("summary, status, published_at")
    .eq("id", input.id)
    .maybeSingle();
  if (!domain) return fail("Career area not found.");
  if (domain.status === input.status) return { ok: true };

  if (input.status === "published") {
    const { count } = await admin
      .from("career_roles")
      .select("id", { head: true, count: "exact" })
      .eq("domain_id", input.id)
      .eq("status", "published");
    const problems = domainPublishProblems({
      summary: domain.summary as string | null,
      publishedRoles: count ?? 0,
    });
    if (problems.length) return fail(problems.join(" "));
  }

  const { error } = await admin
    .from("career_domains")
    .update({
      status: input.status,
      ...(input.status === "published"
        ? { published_at: new Date().toISOString() }
        : {}),
    })
    .eq("id", input.id);
  if (error) return fail("Couldn't change the status. Please try again.");

  await writeAudit({
    actorId,
    action: "career.area_status",
    targetType: "career_domain",
    targetId: input.id,
    metadata: { from: domain.status, to: input.status },
  });
  revalidateCareers();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

export async function createRole(input: {
  domainId: string;
  title: string;
  seniority: number;
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.domainId)) return fail("Missing career area.");

  const title = cleanText(input.title, 100);
  if (!title || title.length < 2)
    return fail("Enter a role title (at least 2 characters).");
  const seniority = [1, 2, 3, 4].includes(input.seniority)
    ? input.seniority
    : 1;
  const slug = await freeSlug("career_roles", title, 64);
  if (!slug) return fail("That title can't be used. Try letters and numbers.");

  const admin = getSupabaseAdmin();
  const { data: last } = await admin
    .from("career_roles")
    .select("sort")
    .eq("domain_id", input.domainId)
    .order("sort", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await admin
    .from("career_roles")
    .insert({
      domain_id: input.domainId,
      title,
      slug,
      seniority,
      sort: ((last?.sort as number) ?? 0) + 1,
    })
    .select("id")
    .single();
  if (error || !data)
    return fail("Couldn't create the role. Please try again.");

  await writeAudit({
    actorId,
    action: "career.role_created",
    targetType: "career_role",
    targetId: data.id,
    metadata: { title },
  });
  revalidateCareers();
  return { ok: true, id: data.id };
}

export async function updateRole(input: {
  id: string;
  title: string;
  summary: string;
  seniority: number;
  responsibilities: string;
  entryExpectations: string;
  evidenceExamples: string;
  sort: number;
  ownerId: string;
  reviewedAt: string;
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.id)) return fail("Missing role.");

  const title = cleanText(input.title, 100);
  if (!title || title.length < 2)
    return fail("Enter a role title (at least 2 characters).");
  const owner = await validOwner(input.ownerId);
  if (owner === false) return fail("Choose an owner from the list.");
  const reviewedAt = input.reviewedAt ? toReviewDate(input.reviewedAt) : null;
  if (input.reviewedAt && !reviewedAt)
    return fail("The review date must be a real date, not in the future.");

  const admin = getSupabaseAdmin();
  const { data: before } = await admin
    .from("career_roles")
    .select("status, version")
    .eq("id", input.id)
    .maybeSingle();
  if (!before) return fail("Role not found.");

  const responsibilities = linesToList(input.responsibilities ?? "");
  const evidence = linesToList(input.evidenceExamples ?? "");
  if (before.status === "published" && responsibilities.length < 2)
    return fail("A published role needs at least 2 responsibilities.");

  const { error } = await admin
    .from("career_roles")
    .update({
      title,
      summary: cleanText(input.summary, 1000),
      seniority: [1, 2, 3, 4].includes(input.seniority) ? input.seniority : 1,
      responsibilities,
      entry_expectations: cleanText(input.entryExpectations, 1000),
      evidence_examples: evidence,
      sort: Number.isInteger(input.sort) ? input.sort : 0,
      owner_id: owner,
      reviewed_at: reviewedAt,
      ...(before.status === "published"
        ? { version: (before.version as number) + 1 }
        : {}),
    })
    .eq("id", input.id);
  if (error) return fail("Couldn't save the role. Please try again.");

  await writeAudit({
    actorId,
    action: "career.role_updated",
    targetType: "career_role",
    targetId: input.id,
    metadata: {
      title,
      version:
        before.status === "published"
          ? (before.version as number) + 1
          : before.version,
    },
  });
  revalidateCareers();
  return { ok: true };
}

export async function setRoleStatus(input: {
  id: string;
  status: ContentStatus;
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.id) || !isContentStatus(input.status))
    return fail("Missing role.");

  const admin = getSupabaseAdmin();
  const { data: role } = await admin
    .from("career_roles")
    .select("domain_id, summary, responsibilities, status, published_at")
    .eq("id", input.id)
    .maybeSingle();
  if (!role) return fail("Role not found.");
  if (role.status === input.status) return { ok: true };

  if (input.status === "published") {
    const { data: reqs } = await admin
      .from("career_role_requirements")
      .select("id, importance, career_requirement_skills(skill_id)")
      .eq("role_id", input.id);
    const problems = rolePublishProblems({
      summary: role.summary as string | null,
      responsibilities: (role.responsibilities as string[] | null) ?? [],
      requirements: (reqs ?? []).map((r) => ({
        importance: r.importance === "optional" ? "optional" : "required",
        skillCount: Array.isArray(r.career_requirement_skills)
          ? r.career_requirement_skills.length
          : 0,
      })),
    });
    if (problems.length) return fail(problems.join(" "));
  }

  // Taking the last published role out of a published area would leave members
  // looking at an empty area: refuse and say what to do instead.
  if (role.status === "published") {
    const [{ count }, { data: domain }] = await Promise.all([
      admin
        .from("career_roles")
        .select("id", { head: true, count: "exact" })
        .eq("domain_id", role.domain_id)
        .eq("status", "published"),
      admin
        .from("career_domains")
        .select("status")
        .eq("id", role.domain_id)
        .maybeSingle(),
    ]);
    if (domain?.status === "published" && (count ?? 0) <= 1)
      return fail(
        "This is the last published role in a published area. Move the area back to Draft first.",
      );
  }

  const { error } = await admin
    .from("career_roles")
    .update({
      status: input.status,
      ...(input.status === "published"
        ? { published_at: new Date().toISOString() }
        : {}),
    })
    .eq("id", input.id);
  if (error) return fail("Couldn't change the status. Please try again.");

  await writeAudit({
    actorId,
    action: "career.role_status",
    targetType: "career_role",
    targetId: input.id,
    metadata: { from: role.status, to: input.status },
  });
  revalidateCareers();
  return { ok: true };
}

/** Only a role that has never been published can be deleted; others are archived. */
export async function deleteRole(input: { id: string }): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.id)) return fail("Missing role.");

  const admin = getSupabaseAdmin();
  const { data: role } = await admin
    .from("career_roles")
    .select("title, published_at, domain_id")
    .eq("id", input.id)
    .maybeSingle();
  if (!role) return fail("Role not found.");
  if (role.published_at)
    return fail("This role has been published before. Archive it instead.");

  const { error } = await admin
    .from("career_roles")
    .delete()
    .eq("id", input.id);
  if (error) return fail("Couldn't delete the role. Please try again.");

  await writeAudit({
    actorId,
    action: "career.role_deleted",
    targetType: "career_domain",
    targetId: role.domain_id as string,
    metadata: { title: role.title },
  });
  revalidateCareers();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Requirements ("skills this role needs")
// ---------------------------------------------------------------------------

export async function saveRequirement(input: {
  roleId: string;
  requirementId?: string;
  label: string;
  requiredLevel: number;
  importance: "required" | "optional";
  skillIds: string[];
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.roleId)) return fail("Missing role.");

  const label = cleanText(input.label, 80);
  if (!label || label.length < 2)
    return fail("Name the requirement (at least 2 characters).");
  const level = toProficiencyLevel(input.requiredLevel);
  if (!level) return fail("Choose the level needed.");
  const importance = input.importance === "optional" ? "optional" : "required";
  const skillIds = [...new Set((input.skillIds ?? []).filter(isUuid))].slice(
    0,
    12,
  );
  if (skillIds.length === 0) return fail("Link at least one skill.");

  const admin = getSupabaseAdmin();
  let requirementId = input.requirementId;

  if (requirementId && importance === "optional") {
    const { data: role } = await admin
      .from("career_roles")
      .select("status")
      .eq("id", input.roleId)
      .maybeSingle();
    if (role?.status === "published") {
      const { count } = await admin
        .from("career_role_requirements")
        .select("id", { head: true, count: "exact" })
        .eq("role_id", input.roleId)
        .eq("importance", "required")
        .neq("id", requirementId);
      if ((count ?? 0) < 2)
        return fail("A published role needs at least 2 required skills.");
    }
  }

  if (requirementId) {
    if (!isUuid(requirementId)) return fail("Missing requirement.");
    const { error } = await admin
      .from("career_role_requirements")
      .update({ label, required_level: level, importance })
      .eq("id", requirementId)
      .eq("role_id", input.roleId);
    if (error) {
      return fail(
        error.code === "23505"
          ? "This role already has a requirement with that name."
          : "Couldn't save the requirement. Please try again.",
      );
    }
    await admin
      .from("career_requirement_skills")
      .delete()
      .eq("requirement_id", requirementId);
  } else {
    const { data: last } = await admin
      .from("career_role_requirements")
      .select("sort")
      .eq("role_id", input.roleId)
      .order("sort", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data, error } = await admin
      .from("career_role_requirements")
      .insert({
        role_id: input.roleId,
        label,
        required_level: level,
        importance,
        sort: ((last?.sort as number) ?? 0) + 1,
      })
      .select("id")
      .single();
    if (error || !data) {
      return fail(
        error?.code === "23505"
          ? "This role already has a requirement with that name."
          : "Couldn't add the requirement. Please try again.",
      );
    }
    requirementId = data.id as string;
  }

  const { error: linkError } = await admin
    .from("career_requirement_skills")
    .insert(
      skillIds.map((skill_id) => ({ requirement_id: requirementId, skill_id })),
    );
  if (linkError)
    return fail("Saved, but linking skills failed. Please try again.");

  await bumpIfPublished(input.roleId);
  await writeAudit({
    actorId,
    action: "career.requirement_saved",
    targetType: "career_role",
    targetId: input.roleId,
    metadata: { label, level, importance, skills: skillIds.length },
  });
  revalidateCareers();
  return { ok: true };
}

export async function removeRequirement(input: {
  roleId: string;
  requirementId: string;
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.roleId) || !isUuid(input.requirementId))
    return fail("Missing requirement.");

  const admin = getSupabaseAdmin();
  const { data: role } = await admin
    .from("career_roles")
    .select("status")
    .eq("id", input.roleId)
    .maybeSingle();
  if (role?.status === "published") {
    const { count } = await admin
      .from("career_role_requirements")
      .select("id", { head: true, count: "exact" })
      .eq("role_id", input.roleId)
      .eq("importance", "required")
      .neq("id", input.requirementId);
    if ((count ?? 0) < 2)
      return fail("A published role needs at least 2 required skills.");
  }

  const { data: removed, error } = await admin
    .from("career_role_requirements")
    .delete()
    .eq("id", input.requirementId)
    .eq("role_id", input.roleId)
    .select("label")
    .maybeSingle();
  if (error) return fail("Couldn't remove the requirement. Please try again.");

  await bumpIfPublished(input.roleId);
  await writeAudit({
    actorId,
    action: "career.requirement_removed",
    targetType: "career_role",
    targetId: input.roleId,
    metadata: { label: removed?.label ?? null },
  });
  revalidateCareers();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Where a role leads
// ---------------------------------------------------------------------------

export async function addTransition(input: {
  fromRoleId: string;
  toRoleId: string;
  note: string;
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.fromRoleId) || !isUuid(input.toRoleId))
    return fail("Choose a role.");
  if (input.fromRoleId === input.toRoleId)
    return fail("A role can't lead to itself.");

  const { error } = await getSupabaseAdmin()
    .from("career_role_transitions")
    .insert({
      from_role_id: input.fromRoleId,
      to_role_id: input.toRoleId,
      note: cleanText(input.note, 300),
    });
  if (error) {
    return fail(
      error.code === "23505"
        ? "That route is already listed."
        : "Couldn't add the route. Please try again.",
    );
  }

  await writeAudit({
    actorId,
    action: "career.transition_added",
    targetType: "career_role",
    targetId: input.fromRoleId,
    metadata: { to_role_id: input.toRoleId },
  });
  revalidateCareers();
  return { ok: true };
}

export async function removeTransition(input: {
  fromRoleId: string;
  toRoleId: string;
}): Promise<ActionResult> {
  const actorId = await requireOps();
  if (!actorId) return fail(NO_ACCESS);
  if (!isUuid(input.fromRoleId) || !isUuid(input.toRoleId))
    return fail("Missing route.");

  const { error } = await getSupabaseAdmin()
    .from("career_role_transitions")
    .delete()
    .eq("from_role_id", input.fromRoleId)
    .eq("to_role_id", input.toRoleId);
  if (error) return fail("Couldn't remove the route. Please try again.");

  await writeAudit({
    actorId,
    action: "career.transition_removed",
    targetType: "career_role",
    targetId: input.fromRoleId,
    metadata: { to_role_id: input.toRoleId },
  });
  revalidateCareers();
  return { ok: true };
}
