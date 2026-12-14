"use server";

import { revalidatePath } from "next/cache";
import { getCurrentMember } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";

export type CheckInResult = { ok: true } | { ok: false; error: string };

const MAX_PER_HOUR = 30;

/**
 * A Pod Leader logs a check-in or note on someone they look after. The
 * leader is the signed-in member; the server confirms they are that
 * person's current steward before saving anything.
 */
export async function logCheckIn(input: {
  attributionId: string;
  kind: "check_in" | "note";
  body: string;
}): Promise<CheckInResult> {
  const me = await getCurrentMember();
  if (!me) return { ok: false, error: "Please sign in again." };
  if (me.status !== "active")
    return { ok: false, error: "Your account isn't active." };

  const kind = input.kind === "note" ? "note" : "check_in";
  const body = String(input.body ?? "").trim();
  if (body.length < 3)
    return { ok: false, error: "Write a few words about it." };
  if (body.length > 1000)
    return { ok: false, error: "Keep it under 1,000 characters." };

  const admin = getSupabaseAdmin();
  const { data: row } = await admin
    .from("referral_attributions")
    .select("id, steward_member_id, status")
    .eq("id", input.attributionId)
    .maybeSingle();
  if (!row || row.steward_member_id !== me.id || row.status === "void")
    return { ok: false, error: "You can only log check-ins for your people." };

  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await admin
    .from("referral_check_ins")
    .select("id", { count: "exact", head: true })
    .eq("author_id", me.id)
    .gte("created_at", since);
  if ((count ?? 0) >= MAX_PER_HOUR)
    return { ok: false, error: "That's a lot of check-ins. Try again later." };

  const { error } = await admin.from("referral_check_ins").insert({
    attribution_id: row.id,
    author_id: me.id,
    kind,
    body,
  });
  if (error) return { ok: false, error: "Couldn't save that. Try again." };

  revalidatePath("/referrals");
  revalidatePath("/admin/referrals");
  return { ok: true };
}
