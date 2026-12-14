import "server-only";
import { cache } from "react";
import { getSupabaseAdmin } from "@/lib/supabase";
import { normalizeHandle } from "./public-profile";
import { summarizeRecognition, type RecognitionRow } from "./recognition-types";

/**
 * Everything a public profile page (/experts/<handle>) shows. Built only from
 * public-safe fields: never phone, email, CV, LinkedIn (member_contact is
 * private), KYC documents or certificate files.
 */
export type PublicProfile = {
  memberId: string;
  handle: string;
  fullName: string;
  headline: string | null;
  jobTitle: string | null;
  location: string | null;
  bio: string | null;
  languages: string[];
  yearsExperience: number | null;
  industryExperience: string | null;
  pod: { name: string; slug: string } | null;
  skills: string[];
  certifications: {
    id: string;
    name: string;
    issuer: string | null;
    year: number | null;
  }[];
  vLevel: number;
  badges: { key: string; label: string; description: string }[];
  /** Verified mentors: their public booking page. */
  bookingPath: string | null;
  updatedAt: string | null;
};

const clean = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim() : null;

/**
 * True when the member's years of experience is still the temporary
 * management estimate (scripts/eten/backfill-member-details.mjs, 14 Dec 2026):
 * an estimate was written and the member hasn't saved their own details or
 * profile since. Hidden from public pages until then.
 */
async function hasEstimatedYears(memberId: string): Promise<boolean> {
  const admin = getSupabaseAdmin();
  const [{ data: estimate }, { data: ownSave }] = await Promise.all([
    admin
      .from("audit_log")
      .select("created_at")
      .eq("target_id", memberId)
      .eq("action", "member_details_backfilled")
      .eq("metadata->>years_experience_source", "management estimate")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from("audit_log")
      .select("created_at")
      .eq("target_id", memberId)
      .in("action", ["member.details_updated", "member.profile_updated"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (!estimate) return false;
  return !ownSave || ownSave.created_at < estimate.created_at;
}

/**
 * Load a profile by handle, or null when it must not be shown: unknown
 * handle, switched off by the member, or the member is not active or has
 * never signed in (claimed). Reads through service_role (anon has no access
 * to ETEN tables), so this function is the access check.
 */
export const loadPublicProfile = cache(
  async (rawHandle: string): Promise<PublicProfile | null> => {
    const handle = normalizeHandle(decodeURIComponent(rawHandle));
    if (!handle) return null;
    const admin = getSupabaseAdmin();

    const { data: p } = await admin
      .from("profiles")
      .select(
        "member_id, public_handle, profile_public, full_name, headline, job_title, location, bio, languages, years_experience, industry_experience, primary_specialization_pod_id, updated_at",
      )
      .eq("public_handle", handle)
      .maybeSingle();
    if (!p || p.profile_public === false) return null;

    const { data: m } = await admin
      .from("members")
      .select("status, claimed_at, v_level")
      .eq("id", p.member_id)
      .maybeSingle();
    if (!m || m.status !== "active" || !m.claimed_at) return null;

    const [
      { data: pod },
      { data: skillRows },
      { data: certs },
      { data: recognitionRows },
      { data: mentor },
      yearsEstimated,
    ] = await Promise.all([
      p.primary_specialization_pod_id
        ? admin
            .from("pods")
            .select("name, slug")
            .eq("id", p.primary_specialization_pod_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      admin
        .from("member_skills")
        .select("skills(name, is_active)")
        .eq("member_id", p.member_id),
      // Verified credentials only, and only their metadata.
      admin
        .from("certifications")
        .select("id, name, issuer, date_obtained")
        .eq("member_id", p.member_id)
        .eq("verification_status", "verified")
        .order("date_obtained", { ascending: false, nullsFirst: false }),
      admin
        .from("recognition_events")
        .select("kind, badge_key, points, label, created_at")
        .eq("member_id", p.member_id),
      admin
        .from("mentor_profiles")
        .select("mentor_status, handle")
        .eq("member_id", p.member_id)
        .maybeSingle(),
      hasEstimatedYears(p.member_id),
    ]);

    const skills = (skillRows ?? [])
      .map(
        (r) =>
          r.skills as unknown as { name: string; is_active: boolean } | null,
      )
      .filter((s): s is { name: string; is_active: boolean } =>
        Boolean(s?.is_active),
      )
      .map((s) => s.name);

    const recognition = summarizeRecognition(
      (recognitionRows ?? []) as RecognitionRow[],
    );

    const isMentor = Boolean(mentor) && mentor?.mentor_status !== "candidate";
    const bookingPath = isMentor
      ? mentor?.handle
        ? `/mentorship/m/${mentor.handle}`
        : `/mentorship/book/${p.member_id}`
      : null;

    return {
      memberId: p.member_id,
      handle: p.public_handle as string,
      fullName: clean(p.full_name) ?? "ETEN member",
      headline: clean(p.headline),
      jobTitle: clean(p.job_title),
      location: clean(p.location),
      bio: clean(p.bio),
      languages: (p.languages ?? []).filter(Boolean),
      // A management estimate is never published as the member's own figure.
      yearsExperience:
        !yearsEstimated && typeof p.years_experience === "number"
          ? p.years_experience
          : null,
      industryExperience: clean(p.industry_experience),
      pod: pod ? { name: pod.name, slug: pod.slug } : null,
      skills,
      certifications: (certs ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        issuer: clean(c.issuer),
        year: c.date_obtained
          ? new Date(c.date_obtained).getUTCFullYear()
          : null,
      })),
      vLevel: m.v_level ?? 0,
      badges: recognition.badges.map((b) => ({
        key: b.key,
        label: b.label,
        description: b.description,
      })),
      bookingPath,
      updatedAt: p.updated_at ?? null,
    };
  },
);

/**
 * Whether search engines should index the page. Near-empty profiles are
 * served but marked noindex: hundreds of name-only pages read as thin
 * content and can lower how Google ranks the whole site. A profile qualifies
 * once it says what the person does (headline or job title) and has some
 * substance (a bio, skills, a pod or a verified certification).
 */
export function isIndexable(p: PublicProfile): boolean {
  const saysWhatTheyDo = Boolean(p.headline || p.jobTitle);
  const hasSubstance =
    Boolean(p.bio && p.bio.length >= 40) ||
    p.skills.length > 0 ||
    Boolean(p.pod) ||
    p.certifications.length > 0;
  return saysWhatTheyDo && hasSubstance;
}
