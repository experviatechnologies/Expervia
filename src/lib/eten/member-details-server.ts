import "server-only";
import { cache } from "react";
import { getSupabaseAdmin } from "@/lib/supabase";
import { missingDetails, type DetailsSnapshot } from "./member-details";

/**
 * A member's required details as stored (profiles + member_contact), read
 * with service_role after the caller's identity is verified. Cached per
 * request so the app gate and the page share one read.
 */
export const loadDetails = cache(
  async (memberId: string): Promise<DetailsSnapshot> => {
    const admin = getSupabaseAdmin();
    const [{ data: p }, { data: c, error: cError }] = await Promise.all([
      admin
        .from("profiles")
        .select("full_name, location, job_title, years_experience, resume_path")
        .eq("member_id", memberId)
        .maybeSingle(),
      admin
        .from("member_contact")
        .select("phone, consent_at")
        .eq("member_id", memberId)
        .maybeSingle(),
    ]);
    // Migration 59 not run yet: treat contact details as present so the app
    // never locks everyone out because of a missing table.
    const pending = Boolean(cError);
    return {
      fullName: (p?.full_name as string) ?? null,
      phone: pending ? "pending-migration" : ((c?.phone as string) ?? null),
      location: (p?.location as string) ?? null,
      jobTitle: (p?.job_title as string) ?? null,
      yearsExperience: (p?.years_experience as number | null) ?? null,
      hasCv: Boolean(p?.resume_path),
      consentAt: pending
        ? "pending-migration"
        : ((c?.consent_at as string) ?? null),
    };
  },
);

/** True when the member still has required details to give. */
export async function needsDetails(memberId: string): Promise<boolean> {
  return missingDetails(await loadDetails(memberId)).length > 0;
}

/**
 * Store the phone number a person gave on a sign-up or booking form, so the
 * "Your details" step opens with it filled in. Fill-only: an existing number
 * is never replaced, because these public forms only prove an email address,
 * not who owns the account. Consent is NOT recorded here: the member still
 * confirms sharing on the details step. Best effort: a failure is logged and
 * never fails the form.
 */
export async function saveSignupPhone(
  memberId: string,
  phone: string,
): Promise<void> {
  const admin = getSupabaseAdmin();
  const { error: insertError } = await admin
    .from("member_contact")
    .upsert(
      { member_id: memberId, phone },
      { onConflict: "member_id", ignoreDuplicates: true },
    );
  const { error: fillError } = await admin
    .from("member_contact")
    .update({ phone })
    .eq("member_id", memberId)
    .is("phone", null);
  const error = insertError ?? fillError;
  if (error) console.error("signup phone save failed", error.message);
}

/**
 * Phone, gender and consent given on the ETEN Talent sign-up form (SQL 79 adds
 * member_contact.gender). The member ticked the consent box there, so
 * consent_at is recorded now. Gender is private: never shown to employers.
 */
export async function saveTalentSignupDetails(
  memberId: string,
  phone: string,
  gender: "female" | "male",
): Promise<void> {
  const admin = getSupabaseAdmin();
  const { error } = await admin
    .from("member_contact")
    .upsert(
      {
        member_id: memberId,
        phone,
        gender,
        consent_at: new Date().toISOString(),
      },
      { onConflict: "member_id" },
    );
  if (error) console.error("talent signup details save failed", error.message);
}
