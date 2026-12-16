/**
 * Career & Development (Talent Intelligence PRD, 15 Dec 2026): shared scales,
 * labels and the skill-gap calculation. Pure: no database, safe to import from
 * server and client code and from tests.
 *
 * Two separate scales, never mixed:
 *  - Proficiency (per skill): 1 Beginner .. 4 Expert (PRD 6.3.2). An ETEN
 *    framework, not a vendor certification level.
 *  - Seniority (per role): 1 Entry .. 4 Lead.
 * V-levels (v-levels.ts) stay the member-level readiness ladder and are not
 * derived from either (decision D3).
 *
 * Provenance: a member's OWN rating is "self-declared". A skill only counts as
 * "validated" when reviewed evidence says so (TI-9). A self-declared skill is
 * never shown as validated.
 */

export type ProficiencyLevel = 1 | 2 | 3 | 4;

export const PROFICIENCY_LEVELS: {
  level: ProficiencyLevel;
  label: string;
  description: string;
}[] = [
  {
    level: 1,
    label: "Beginner",
    description:
      "Understands the foundations; needs guidance for practical tasks.",
  },
  {
    level: 2,
    label: "Intermediate",
    description:
      "Completes common tasks with limited guidance and can explain the main decisions.",
  },
  {
    level: 3,
    label: "Advanced",
    description:
      "Delivers complex tasks independently and troubleshoots common problems.",
  },
  {
    level: 4,
    label: "Expert",
    description:
      "Designs or leads complex solutions, weighs trade-offs and mentors others.",
  },
];

export function isProficiencyLevel(value: unknown): value is ProficiencyLevel {
  return value === 1 || value === 2 || value === 3 || value === 4;
}

/** Turns form or database input into a level, or null when it isn't one. */
export function toProficiencyLevel(value: unknown): ProficiencyLevel | null {
  const n = typeof value === "string" ? Number(value) : value;
  return isProficiencyLevel(n) ? n : null;
}

export function proficiencyLabel(level: number | null | undefined): string {
  return (
    PROFICIENCY_LEVELS.find((p) => p.level === level)?.label ?? "Not rated"
  );
}

export type Seniority = 1 | 2 | 3 | 4;

export const SENIORITY_LEVELS: { level: Seniority; label: string }[] = [
  { level: 1, label: "Entry" },
  { level: 2, label: "Mid" },
  { level: 3, label: "Senior" },
  { level: 4, label: "Lead" },
];

export function seniorityLabel(level: number | null | undefined): string {
  return SENIORITY_LEVELS.find((s) => s.level === level)?.label ?? "Entry";
}

export type ContentStatus = "draft" | "published" | "archived";

export const CONTENT_STATUSES: { status: ContentStatus; label: string }[] = [
  { status: "draft", label: "Draft" },
  { status: "published", label: "Published" },
  { status: "archived", label: "Archived" },
];

export function isContentStatus(value: unknown): value is ContentStatus {
  return value === "draft" || value === "published" || value === "archived";
}

export type SkillSource = "self_declared" | "validated";

export const SKILL_SOURCE_LABELS: Record<SkillSource, string> = {
  self_declared: "Self-declared",
  validated: "Validated",
};

/** Lower-case URL slug from a name: "Cloud Security Engineer" -> cloud-security-engineer. */
export function careerSlug(name: string, maxLength = 48): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

// ---------------------------------------------------------------------------
// Skill gap: a role's requirements against a member's skills
// ---------------------------------------------------------------------------

/**
 * One thing a role needs, e.g. "Cloud networking at level 2". Skills are
 * vendor-specific, so a requirement is met by ANY ONE of its skills
 * (Azure Networking, AWS VPC or GCP VPC).
 */
export type RoleRequirement = {
  id: string;
  label: string;
  requiredLevel: ProficiencyLevel;
  importance: "required" | "optional";
  skills: { skillId: string; skillName: string }[];
};

export type MemberSkillLevel = {
  skillId: string;
  /** The member's own rating; null when they listed the skill without rating it. */
  declaredLevel: ProficiencyLevel | null;
  /** Level confirmed by reviewed evidence (TI-9); null until then. */
  validatedLevel?: ProficiencyLevel | null;
};

/**
 * met_validated  reviewed evidence meets the required level
 * met_declared   the member's own rating meets it (not yet validated)
 * below          the member has a matching skill, rated below what is needed
 * unrated        the member lists a matching skill but has not rated it
 * missing        the member lists none of the matching skills
 */
export type GapStatus =
  | "met_validated"
  | "met_declared"
  | "below"
  | "unrated"
  | "missing";

export type GapItem = RoleRequirement & {
  status: GapStatus;
  /** The member's skill that best meets this requirement, if any. */
  matchedSkillId: string | null;
  declaredLevel: ProficiencyLevel | null;
  validatedLevel: ProficiencyLevel | null;
  /** Levels still to gain, from the best known level (0 when met). */
  shortBy: number;
};

export type GapSummary = {
  items: GapItem[];
  requiredTotal: number;
  /** Required items met, by the member's own rating or by validation. */
  requiredMet: number;
  /** Required items met by validated evidence only. */
  requiredValidated: number;
};

const STATUS_RANK: Record<GapStatus, number> = {
  missing: 0,
  below: 1,
  unrated: 2,
  met_declared: 3,
  met_validated: 4,
};

function judge(
  requiredLevel: number,
  mine: MemberSkillLevel | undefined,
): { status: GapStatus; shortBy: number } {
  if (!mine) return { status: "missing", shortBy: requiredLevel };
  const declared = mine.declaredLevel ?? null;
  const validated = mine.validatedLevel ?? null;
  if (validated !== null && validated >= requiredLevel)
    return { status: "met_validated", shortBy: 0 };
  if (declared !== null && declared >= requiredLevel)
    return { status: "met_declared", shortBy: 0 };
  if (declared === null && validated === null)
    return { status: "unrated", shortBy: requiredLevel };
  const best = Math.max(declared ?? 0, validated ?? 0);
  return { status: "below", shortBy: Math.max(0, requiredLevel - best) };
}

export function skillGap(
  requirements: RoleRequirement[],
  memberSkills: MemberSkillLevel[],
): GapSummary {
  const bySkill = new Map(memberSkills.map((s) => [s.skillId, s]));

  const items: GapItem[] = requirements.map((r) => {
    // The member's best matching skill: highest status, then smallest gap.
    let best: { status: GapStatus; shortBy: number; skillId: string | null } = {
      status: "missing",
      shortBy: r.requiredLevel,
      skillId: null,
    };
    for (const s of r.skills) {
      const mine = bySkill.get(s.skillId);
      if (!mine) continue;
      const j = judge(r.requiredLevel, mine);
      if (
        best.skillId === null ||
        STATUS_RANK[j.status] > STATUS_RANK[best.status] ||
        (STATUS_RANK[j.status] === STATUS_RANK[best.status] &&
          j.shortBy < best.shortBy)
      ) {
        best = { ...j, skillId: s.skillId };
      }
    }
    const matched = best.skillId ? bySkill.get(best.skillId) : undefined;
    return {
      ...r,
      status: best.status,
      shortBy: best.shortBy,
      matchedSkillId: best.skillId,
      declaredLevel: matched?.declaredLevel ?? null,
      validatedLevel: matched?.validatedLevel ?? null,
    };
  });

  // Required before optional, then the biggest gaps first, then by label.
  items.sort(
    (a, b) =>
      (a.importance === b.importance
        ? 0
        : a.importance === "required"
          ? -1
          : 1) ||
      STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
      b.shortBy - a.shortBy ||
      a.label.localeCompare(b.label),
  );

  const required = items.filter((i) => i.importance === "required");
  return {
    items,
    requiredTotal: required.length,
    requiredMet: required.filter(
      (i) => i.status === "met_declared" || i.status === "met_validated",
    ).length,
    requiredValidated: required.filter((i) => i.status === "met_validated")
      .length,
  };
}

// ---------------------------------------------------------------------------
// Content editing (admin): text lists and publish checks
// ---------------------------------------------------------------------------

/** One item per line from a textarea: trimmed, blanks dropped, capped. */
export function linesToList(
  text: string,
  maxItems = 12,
  maxLength = 300,
): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean)
    .slice(0, maxItems)
    .map((l) => l.slice(0, maxLength));
}

export type RoleForChecks = {
  summary: string | null;
  responsibilities: string[];
  requirements: { importance: "required" | "optional"; skillCount: number }[];
};

/** Why a role can't be published yet; empty when it can. */
export function rolePublishProblems(role: RoleForChecks): string[] {
  const problems: string[] = [];
  if (!role.summary?.trim()) problems.push("Add a summary.");
  if (role.responsibilities.length < 2)
    problems.push("List at least 2 responsibilities.");
  const required = role.requirements.filter((r) => r.importance === "required");
  if (required.length < 2) problems.push("Add at least 2 required skills.");
  if (role.requirements.some((r) => r.skillCount === 0))
    problems.push("Every requirement needs at least one linked skill.");
  return problems;
}

/** Why a career area can't be published yet; empty when it can. */
export function domainPublishProblems(domain: {
  summary: string | null;
  publishedRoles: number;
}): string[] {
  const problems: string[] = [];
  if (!domain.summary?.trim()) problems.push("Add a summary.");
  if (domain.publishedRoles < 1)
    problems.push("Publish at least one role first.");
  return problems;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string =>
  typeof v === "string" && UUID_RE.test(v);

/** A YYYY-MM-DD date that is real and not in the future; null otherwise. */
export function toReviewDate(
  value: unknown,
  today = new Date(),
): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return null;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value)
    return null;
  return value <= today.toISOString().slice(0, 10) ? value : null;
}
