import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import { getResendClient } from "@/lib/email";
import { emailPayload, greetingFor } from "@/lib/email-template";
import {
  loadUnsubscribed,
  unsubscribeOneClickUrl,
  unsubscribePageUrl,
} from "@/lib/email-unsubscribe";
import { ACTIVATION_DAYS, activationUrl } from "@/lib/crm/activation";
import { writeAudit } from "@/lib/eten/audit";
import { sendPush } from "@/lib/pwa/push";

/**
 * Manual account activation by staff (14 Dec 2026).
 *
 * For accounts that were created for people (migration, CRM import) and never
 * activated. Staff activate the account: it is confirmed and marked activated
 * straight away, so the person counts as an activated member everywhere, and
 * they get an email saying so, with a link to set their password (the same
 * signed 14-day link the CRM activation emails use). A push is attempted too,
 * though someone who never signed in has no device registered yet.
 *
 * Management decision (14 Dec 2026): until the person signs in themselves,
 * they are NOT counted in the member-details completion figures (see
 * loadAdminActivated). The audit log entry is the record of who did it.
 */

export const ADMIN_ACTIVATION_ACTION = "member.activated_by_admin";
/** People handled per call: each email is paced, so keep calls short. */
export const ACTIVATION_CHUNK = 20;
const SEND_DELAY_MS = 600;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ActivationRunResult = {
  activated: number;
  emailed: number;
  skipped: number;
  failed: { memberId: string; error: string }[];
  /** Never-activated accounts still left after this call. */
  remaining: number;
};

/** Ids of active, never-activated, non-staff accounts, oldest first. */
export async function neverActivatedIds(): Promise<string[]> {
  const { data, error } = await fetchAllRows<{ id: string }>((a, b) =>
    getSupabaseAdmin()
      .from("members")
      .select("id")
      .is("claimed_at", null)
      .eq("status", "active")
      .neq("role", "operations")
      .order("created_at")
      .order("id")
      .range(a, b),
  );
  if (error) throw new Error(error.message);
  return data.map((m) => m.id);
}

function activatedEmail(fullName: string | null, email: string, url: string) {
  return {
    subject: "Your ETEN account has been activated",
    content: {
      brand: "eten" as const,
      preview: "Set a password to sign in. It takes about a minute.",
      greeting: greetingFor(fullName),
      paragraphs: [
        "Good news: the ETEN team has activated your account on the Expervia Technology Experts Network.",
        "Set a password to sign in. From there you can join specialist pods, find mentors and hear about opportunities first.",
      ],
      cta: { label: "Set my password", url },
      showLink: true,
      smallPrint: [
        `This link works for ${ACTIVATION_DAYS} days. After that, choose "Forgot password" on the sign-in page with this email address.`,
        "Not expecting this? Reply to this email and we'll close the account.",
      ],
      reason: "You're receiving this because you registered with Expervia.",
      unsubscribe: {
        pageUrl: unsubscribePageUrl(email),
        oneClickUrl: unsubscribeOneClickUrl(email),
      },
    },
  };
}

/**
 * Activate these accounts (at most ACTIVATION_CHUNK), or with `next`, the
 * next chunk of never-activated accounts. Accounts that are already
 * activated, suspended or staff are skipped. Never throws for one person:
 * failures are collected.
 */
export async function runActivation(input: {
  actorId: string;
  memberIds?: string[];
  next?: boolean;
}): Promise<ActivationRunResult> {
  const admin = getSupabaseAdmin();
  const ids = input.next
    ? (await neverActivatedIds()).slice(0, ACTIVATION_CHUNK)
    : [...new Set(input.memberIds ?? [])].slice(0, ACTIVATION_CHUNK);

  const result: ActivationRunResult = {
    activated: 0,
    emailed: 0,
    skipped: 0,
    failed: [],
    remaining: 0,
  };
  if (ids.length === 0) return result;

  const [{ data: members }, { data: profiles }, unsubscribed] =
    await Promise.all([
      admin
        .from("members")
        .select("id, status, role, claimed_at")
        .in("id", ids),
      admin
        .from("profiles")
        .select("member_id, full_name")
        .in("member_id", ids),
      loadUnsubscribed(),
    ]);
  const memberById = new Map((members ?? []).map((m) => [m.id as string, m]));
  const nameById = new Map(
    (profiles ?? []).map((p) => [
      p.member_id as string,
      (p.full_name as string | null) ?? null,
    ]),
  );
  const canEmail = Boolean(process.env.CONTACT_FROM_EMAIL);
  const resend = canEmail ? getResendClient() : null;

  for (const id of ids) {
    const m = memberById.get(id);
    if (
      !m ||
      m.status !== "active" ||
      m.role === "operations" ||
      m.claimed_at
    ) {
      result.skipped += 1;
      continue;
    }
    try {
      const { data: userData, error: userError } =
        await admin.auth.admin.getUserById(id);
      if (userError || !userData?.user) throw new Error("No login found.");
      const email = userData.user.email ?? "";

      // Confirm the login (the claim trigger then stamps claimed_at), and
      // stamp it here too in case the email was already confirmed.
      if (!userData.user.email_confirmed_at) {
        const { error } = await admin.auth.admin.updateUserById(id, {
          email_confirm: true,
        });
        if (error) throw new Error(error.message);
      }
      const { error: claimError } = await admin
        .from("members")
        .update({ claimed_at: new Date().toISOString() })
        .eq("id", id)
        .is("claimed_at", null);
      if (claimError) throw new Error(claimError.message);
      result.activated += 1;

      await writeAudit({
        actorId: input.actorId,
        action: ADMIN_ACTIVATION_ACTION,
        targetType: "member",
        targetId: id,
      });

      // CRM timeline (best effort).
      const { data: contact } = await admin
        .from("crm_contacts")
        .select("id")
        .eq("member_id", id)
        .maybeSingle();
      if (contact) {
        await admin.from("crm_activities").insert({
          contact_id: contact.id,
          type: "system",
          product: "crm",
          event: "account_activated_by_staff",
          subject: "Account activated by staff",
          actor_id: input.actorId,
        });
      }

      // Tell them: email (unless they unsubscribed), plus a push attempt.
      if (resend && email && !unsubscribed.has(email.toLowerCase())) {
        const { subject, content } = activatedEmail(
          nameById.get(id) ?? null,
          email,
          activationUrl(id),
        );
        const { error } = await resend.emails.send(
          emailPayload({
            from: process.env.CONTACT_FROM_EMAIL!,
            to: email,
            subject,
            content,
          }),
        );
        if (error) {
          result.failed.push({
            memberId: id,
            error: `Activated, but the email failed: ${error.message}`,
          });
        } else {
          result.emailed += 1;
        }
        await sleep(SEND_DELAY_MS);
      }
      await sendPush([id], null, {
        title: "Your ETEN account is active",
        body: "Set a password to sign in.",
        url: "/signin",
        tag: "account-activated",
      });
    } catch (err) {
      result.failed.push({
        memberId: id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  result.remaining = (await neverActivatedIds()).length;
  return result;
}

/**
 * Members activated by staff, with when. Paired with each person's last
 * sign-in, this tells who is still waiting to sign in themselves.
 */
export async function loadAdminActivated(): Promise<Map<string, string>> {
  const { data } = await fetchAllRows<{
    target_id: string | null;
    created_at: string;
  }>((a, b) =>
    getSupabaseAdmin()
      .from("audit_log")
      .select("target_id, created_at")
      .eq("action", ADMIN_ACTIVATION_ACTION)
      .order("created_at")
      .order("id")
      .range(a, b),
  );
  const out = new Map<string, string>();
  for (const r of data ?? [])
    if (r.target_id) out.set(r.target_id, r.created_at);
  return out;
}

/** True when staff activated the account and the person hasn't signed in since. */
export function awaitingFirstSignIn(
  activatedAt: string | undefined,
  lastSignIn: string | null | undefined,
): boolean {
  if (!activatedAt) return false;
  return !lastSignIn || Date.parse(lastSignIn) < Date.parse(activatedAt);
}
