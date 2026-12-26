"use server";

import { revalidatePath } from "next/cache";
import { getCurrentMember, isOperations } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { writeAudit } from "@/lib/eten/audit";
import {
  canRefer,
  canonicalEmail,
  cleanReferralCode,
  podLeaderIds,
} from "@/lib/eten/referrals";

/**
 * Referral corrections (step 5). Operations only. Every change needs a
 * written reason (10+ characters) and is written to the audit log with the
 * old and new values. A referral is never deleted: it is voided.
 */

export type ActionResult = { ok: true } | { ok: false; error: string };

async function gate(reason: string, min = 10) {
  if (!(await isOperations()))
    return { error: "You don't have permission to do this." } as const;
  const me = await getCurrentMember();
  if (!me) return { error: "Please sign in again." } as const;
  if (reason.trim().length < min)
    return {
      error: `Give a reason of at least ${min} characters.`,
    } as const;
  return { me } as const;
}

function done(): ActionResult {
  revalidatePath("/admin/referrals");
  revalidatePath("/referrals");
  return { ok: true };
}

/** Approve a held referral, void one, or restore a voided one. */
export async function setReferralStatus(input: {
  attributionId: string;
  status: "active" | "void";
  reason: string;
}): Promise<ActionResult> {
  const g = await gate(input.reason);
  if ("error" in g) return { ok: false, error: g.error! };
  if (input.status !== "active" && input.status !== "void")
    return { ok: false, error: "Invalid status." };

  const admin = getSupabaseAdmin();
  const { data: row } = await admin
    .from("referral_attributions")
    .select("id, status, referred_member_id")
    .eq("id", input.attributionId)
    .maybeSingle();
  if (!row) return { ok: false, error: "Referral not found." };
  if (row.status === input.status)
    return { ok: false, error: "Nothing to change." };

  const { error } = await admin
    .from("referral_attributions")
    .update({
      status: input.status,
      reviewed_by: g.me.id,
      reviewed_at: new Date().toISOString(),
      review_reason: input.reason.trim(),
    })
    .eq("id", row.id);
  if (error) return { ok: false, error: error.message };

  await writeAudit({
    actorId: g.me.id,
    action:
      input.status === "void"
        ? "referral.voided"
        : row.status === "under_review"
          ? "referral.approved"
          : "referral.restored",
    targetType: "member",
    targetId: row.referred_member_id,
    reason: input.reason.trim(),
    metadata: { attribution: row.id, from: row.status, to: input.status },
  });
  return done();
}

/** A member's id from their email (exact, then the same mailbox). */
async function memberIdByEmail(raw: string): Promise<string | null> {
  const email = raw.trim().toLowerCase();
  const admin = getSupabaseAdmin();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error || !data?.users?.length) return null;
    const hit =
      data.users.find((u) => u.email?.toLowerCase() === email) ??
      data.users.find(
        (u) => u.email && canonicalEmail(u.email) === canonicalEmail(email),
      );
    if (hit) return hit.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

/**
 * Who gets the credit, from what staff typed: an email address or a
 * referral code (PL-... or ET-...). Since SQL 107 any member with a working
 * link can be credited, not only Pod Leaders.
 */
async function resolveReferrer(
  raw: string,
): Promise<
  { ok: true; memberId: string; codeId: string } | { ok: false; error: string }
> {
  const value = String(raw ?? "").trim();
  if (!value)
    return { ok: false, error: "Enter the referrer's email or referral code." };
  const admin = getSupabaseAdmin();

  let memberId: string | null = null;
  if (value.includes("@")) {
    memberId = await memberIdByEmail(value);
    if (!memberId)
      return { ok: false, error: "No member found with that email address." };
  } else {
    const code = cleanReferralCode(value);
    const { data: byCode } = code
      ? await admin
          .from("referral_codes")
          .select("member_id")
          .eq("code", code)
          .maybeSingle()
      : { data: null };
    if (!byCode) return { ok: false, error: "No referral link has that code." };
    memberId = byCode.member_id as string;
  }

  const { data: link } = await admin
    .from("referral_codes")
    .select("id, status")
    .eq("member_id", memberId)
    .maybeSingle();
  if (!link || link.status !== "active" || !(await canRefer(memberId)))
    return {
      ok: false,
      error: "That person doesn't have a working referral link.",
    };
  return { ok: true, memberId, codeId: link.id };
}

/** Give a referral to a different member (a Pod Leader or anyone else). */
export async function reassignReferral(input: {
  attributionId: string;
  newReferrer: string;
  reason: string;
}): Promise<ActionResult> {
  const g = await gate(input.reason);
  if ("error" in g) return { ok: false, error: g.error! };

  const admin = getSupabaseAdmin();
  const { data: row } = await admin
    .from("referral_attributions")
    .select("id, referrer_member_id, referred_member_id, steward_member_id")
    .eq("id", input.attributionId)
    .maybeSingle();
  if (!row) return { ok: false, error: "Referral not found." };
  const to = await resolveReferrer(input.newReferrer);
  if (!to.ok) return to;
  const newReferrerId = to.memberId;
  if (row.referrer_member_id === newReferrerId)
    return { ok: false, error: "That person already has this referral." };
  if (row.referred_member_id === newReferrerId)
    return { ok: false, error: "A member can't be their own referrer." };

  // If the old referrer looked after them (or nobody did), the steward
  // follows the SQL 108 rule for the new referrer: a Pod Leader looks after
  // their own people; otherwise the person's own Pod Leader does.
  let stewardChange: {
    steward_member_id: string | null;
    steward_assigned_at: string | null;
  } | null = null;
  if (
    row.steward_member_id === row.referrer_member_id ||
    !row.steward_member_id
  ) {
    let steward: string | null = newReferrerId;
    if (!(await podLeaderIds()).has(newReferrerId)) {
      const { data } = await admin.rpc("pod_steward_for", {
        p_member: row.referred_member_id,
      });
      steward = (data as string | null) ?? null;
    }
    stewardChange = {
      steward_member_id: steward,
      steward_assigned_at: steward ? new Date().toISOString() : null,
    };
  }

  const { error } = await admin
    .from("referral_attributions")
    .update({
      referrer_member_id: newReferrerId,
      code_id: to.codeId,
      ...(stewardChange ?? {}),
      reviewed_by: g.me.id,
      reviewed_at: new Date().toISOString(),
      review_reason: input.reason.trim(),
    })
    .eq("id", row.id);
  if (error) return { ok: false, error: error.message };

  await writeAudit({
    actorId: g.me.id,
    action: "referral.reassigned",
    targetType: "member",
    targetId: row.referred_member_id,
    reason: input.reason.trim(),
    metadata: {
      attribution: row.id,
      from: row.referrer_member_id,
      to: newReferrerId,
      ...(stewardChange ? { steward: stewardChange.steward_member_id } : {}),
    },
  });
  return done();
}

/**
 * Credit a member (a Pod Leader or anyone with a working link) by hand, for a sign-up the link missed
 * (for example they joined from another device). Only for members who
 * joined after referrals started and have no referral yet: there is no
 * credit for people brought in before the system (management decision).
 */
export async function creditReferral(input: {
  memberEmail: string;
  referrer: string;
  reason: string;
}): Promise<ActionResult> {
  const g = await gate(input.reason);
  if ("error" in g) return { ok: false, error: g.error! };
  const email = input.memberEmail.trim().toLowerCase();
  if (!email.includes("@"))
    return { ok: false, error: "Enter the member's email address." };

  const admin = getSupabaseAdmin();
  const memberId = await memberIdByEmail(email);
  if (!memberId)
    return { ok: false, error: "No member found with that email address." };
  const to = await resolveReferrer(input.referrer);
  if (!to.ok) return to;
  const referrerId = to.memberId;
  if (memberId === referrerId)
    return { ok: false, error: "A member can't be credited with themselves." };

  const [{ data: existing }, { data: member }, { data: first }] =
    await Promise.all([
      admin
        .from("referral_attributions")
        .select("id")
        .eq("referred_member_id", memberId)
        .maybeSingle(),
      admin
        .from("members")
        .select("created_at, role")
        .eq("id", memberId)
        .maybeSingle(),
      admin
        .from("referral_codes")
        .select("created_at")
        .order("created_at")
        .limit(1)
        .maybeSingle(),
    ]);
  if (existing)
    return {
      ok: false,
      error:
        "This member already has a referral. Reassign it from the list instead.",
    };
  if (!member || member.role === "operations")
    return { ok: false, error: "That account can't be credited." };
  if (first && member.created_at < first.created_at)
    return {
      ok: false,
      error:
        "This member joined before referral links started, so no one can be credited.",
    };

  const { data: row, error } = await admin
    .from("referral_attributions")
    .insert({
      referred_member_id: memberId,
      referrer_member_id: referrerId,
      code_id: to.codeId,
      method: "manual",
      status: "active",
      attributed_at: member.created_at,
      reviewed_by: g.me.id,
      reviewed_at: new Date().toISOString(),
      review_reason: input.reason.trim(),
    })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.message };

  await admin.from("referral_events").upsert(
    {
      attribution_id: row.id,
      referred_member_id: memberId,
      event: "registered",
      source: "manual_credit",
      event_at: member.created_at,
    },
    { onConflict: "attribution_id,event", ignoreDuplicates: true },
  );
  await writeAudit({
    actorId: g.me.id,
    action: "referral.credited_manually",
    targetType: "member",
    targetId: memberId,
    reason: input.reason.trim(),
    metadata: { attribution: row.id, referrer: referrerId },
  });
  return done();
}

/** Pause or restore a member's referral link. */
export async function setReferralCodeStatus(input: {
  codeId: string;
  status: "active" | "suspended";
  reason: string;
}): Promise<ActionResult> {
  const g = await gate(input.reason, 5);
  if ("error" in g) return { ok: false, error: g.error! };

  const admin = getSupabaseAdmin();
  const { data: code } = await admin
    .from("referral_codes")
    .select("id, member_id, status")
    .eq("id", input.codeId)
    .maybeSingle();
  if (!code) return { ok: false, error: "Referral link not found." };
  if (code.status === input.status)
    return { ok: false, error: `This link is already ${input.status}.` };
  if (input.status === "active") {
    if (!(await canRefer(code.member_id)))
      return {
        ok: false,
        error:
          "This person's account isn't active, so their link can't be turned on.",
      };
  }

  const { error } = await admin
    .from("referral_codes")
    .update({
      status: input.status,
      status_reason: input.reason.trim(),
      status_changed_at: new Date().toISOString(),
      status_changed_by: g.me.id,
    })
    .eq("id", code.id);
  if (error) return { ok: false, error: error.message };

  await writeAudit({
    actorId: g.me.id,
    action:
      input.status === "active"
        ? "referral_code.reactivated"
        : "referral_code.suspended",
    targetType: "member",
    targetId: code.member_id,
    reason: input.reason.trim(),
    metadata: { code: code.id, from: code.status, to: input.status },
  });
  return done();
}

/**
 * Hand someone to a different Pod Leader to look after. The credit (referred
 * by) stays where it is; use reassignReferral to move that.
 */
export async function setSteward(input: {
  attributionId: string;
  stewardId: string;
  reason: string;
}): Promise<ActionResult> {
  const g = await gate(input.reason);
  if ("error" in g) return { ok: false, error: g.error! };

  const admin = getSupabaseAdmin();
  const { data: row } = await admin
    .from("referral_attributions")
    .select("id, referred_member_id, steward_member_id, status")
    .eq("id", input.attributionId)
    .maybeSingle();
  if (!row) return { ok: false, error: "Referral not found." };
  if (row.status === "void")
    return { ok: false, error: "This referral is voided." };
  if (row.steward_member_id === input.stewardId)
    return { ok: false, error: "That leader already looks after them." };
  if (row.referred_member_id === input.stewardId)
    return { ok: false, error: "A member can't look after themselves." };

  const { data: code } = await admin
    .from("referral_codes")
    .select("status")
    .eq("member_id", input.stewardId)
    .maybeSingle();
  if (
    !code ||
    code.status !== "active" ||
    !(await podLeaderIds()).has(input.stewardId)
  )
    return { ok: false, error: "That person isn't a current Pod Leader." };

  const { error } = await admin
    .from("referral_attributions")
    .update({
      steward_member_id: input.stewardId,
      steward_assigned_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (error) return { ok: false, error: error.message };

  await writeAudit({
    actorId: g.me.id,
    action: "referral.steward_changed",
    targetType: "member",
    targetId: row.referred_member_id,
    reason: input.reason.trim(),
    metadata: {
      attribution: row.id,
      from: row.steward_member_id,
      to: input.stewardId,
    },
  });
  return done();
}
