import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { siteConfig } from "@/config/site";
import { getSupabaseAdmin } from "@/lib/supabase";
import { writeAudit } from "@/lib/eten/audit";

/**
 * Referral links (SQL 73; every member since SQL 107, 26 Dec 2026). Pod
 * Leaders' codes start PL-, other members' ET-.
 *
 * A member shares https://experviatechnologies.com/r/<CODE>. Opening it checks
 * the code on the server, records the visit, and gives the browser an
 * HttpOnly cookie holding only a random token (we store its SHA-256). At
 * sign-up (step 2) the server looks the token up itself, so nothing the
 * browser sends can name a different leader.
 *
 * Rules: first valid link wins for 30 days; the same link again records
 * nothing new; a signed-in member opening a link is logged, never attributed;
 * unknown or suspended codes record nothing and simply lead to sign-up.
 */

/**
 * Onboarding stages of a referred member, in order (SQL 73-74). Recorded once
 * each: "registered" by the sign-up route, the rest by database triggers.
 */
export const REFERRAL_STAGES = [
  { key: "registered", label: "Signed up" },
  { key: "activated", label: "Signed in" },
  { key: "details_completed", label: "Details completed" },
  { key: "pod_joined", label: "Joined a pod" },
  { key: "certification_verified", label: "Certification verified" },
  { key: "identity_verified", label: "Identity verified" },
] as const;
export type ReferralStage = (typeof REFERRAL_STAGES)[number]["key"];

export const REFERRAL_COOKIE = "eten_ref";
export const ATTRIBUTION_DAYS = 30;
const DAY_MS = 86_400_000;

const CODE_RE = /^[A-Z0-9-]{4,20}$/;

/** A cleaned code, or null when it can't be a real one (checked before any DB read). */
export function cleanReferralCode(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const c = raw.trim().toUpperCase();
  return CODE_RE.test(c) ? c : null;
}

export function referralUrl(code: string): string {
  return `${siteConfig.url}/r/${encodeURIComponent(code)}`;
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export type UsableCode = { id: string; code: string; memberId: string };

/**
 * Whether a member may refer people: an active, signed-in member who isn't
 * operations staff (SQL 107: every member has a link, 26 Dec 2026). Matches
 * is_referral_eligible() in the database.
 */
export async function canRefer(memberId: string): Promise<boolean> {
  const { data } = await getSupabaseAdmin()
    .from("members")
    .select("status, claimed_at, role")
    .eq("id", memberId)
    .maybeSingle();
  return (
    !!data &&
    data.status === "active" &&
    data.claimed_at !== null &&
    data.role !== "operations"
  );
}

/**
 * Current Pod Leaders: Lead or Co-lead of a pod other than the Main
 * Community, with an active, signed-in account (is_pod_leader() in SQL 73).
 * Holding a referral code no longer means someone leads a pod.
 */
export async function podLeaderIds(): Promise<Set<string>> {
  const { data } = await getSupabaseAdmin()
    .from("pod_memberships")
    .select("member_id, pods(is_main), members(status, claimed_at)")
    .in("role_in_pod", ["lead", "co_lead"]);
  const ids = new Set<string>();
  for (const r of (data ?? []) as unknown as {
    member_id: string;
    pods: { is_main: boolean | null } | null;
    members: { status: string; claimed_at: string | null } | null;
  }[]) {
    if (!r.pods || r.pods.is_main) continue;
    if (r.members?.status !== "active" || !r.members.claimed_at) continue;
    ids.add(r.member_id);
  }
  return ids;
}

/**
 * The code if it exists, is active and belongs to a member who may still
 * refer people. Otherwise null.
 */
export async function findUsableCode(
  raw: string | null | undefined,
): Promise<UsableCode | null> {
  const code = cleanReferralCode(raw);
  if (!code) return null;
  const admin = getSupabaseAdmin();
  const { data: row } = await admin
    .from("referral_codes")
    .select("id, code, member_id, status")
    .eq("code", code)
    .maybeSingle();
  if (!row || row.status !== "active") return null;
  if (!(await canRefer(row.member_id))) return null;
  return { id: row.id, code: row.code, memberId: row.member_id };
}

/** Campaign tags are cleaned and shortened before they are stored. */
const clip = (v: string | null | undefined, n = 80) =>
  v ? v.replace(/[^\w .:/-]/g, "").slice(0, n) || null : null;

export type CaptureResult =
  | { kind: "invalid" }
  | { kind: "returning_member" }
  | { kind: "kept_existing"; sameCode: boolean }
  | { kind: "captured"; token: string; expiresAt: Date };

/** Record a landing on a referral link and decide whether to issue a cookie. */
export async function captureReferralVisit(input: {
  rawCode: string | null;
  existingToken: string | null;
  signedIn: boolean;
  landingPath: string;
  campaign: {
    source?: string | null;
    medium?: string | null;
    name?: string | null;
  };
}): Promise<CaptureResult> {
  const code = await findUsableCode(input.rawCode);
  if (!code) return { kind: "invalid" };

  const admin = getSupabaseAdmin();
  const now = new Date();
  const base = {
    code_id: code.id,
    landing_path: input.landingPath.slice(0, 200),
    campaign_source: clip(input.campaign.source),
    campaign_medium: clip(input.campaign.medium),
    campaign_name: clip(input.campaign.name),
  };

  if (input.signedIn) {
    await admin
      .from("referral_visits")
      .insert({ ...base, outcome: "returning_member" });
    return { kind: "returning_member" };
  }

  if (input.existingToken) {
    const { data: live } = await admin
      .from("referral_visits")
      .select("code_id, outcome, converted_member_id, expires_at")
      .eq("token_hash", sha256(input.existingToken))
      .maybeSingle();
    if (
      live &&
      live.outcome === "captured" &&
      !live.converted_member_id &&
      live.expires_at &&
      Date.parse(live.expires_at) > now.getTime()
    ) {
      if (live.code_id === code.id)
        return { kind: "kept_existing", sameCode: true };
      await admin
        .from("referral_visits")
        .insert({ ...base, outcome: "ignored_existing" });
      return { kind: "kept_existing", sameCode: false };
    }
  }

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + ATTRIBUTION_DAYS * DAY_MS);
  const { error } = await admin.from("referral_visits").insert({
    ...base,
    outcome: "captured",
    token_hash: sha256(token),
    expires_at: expiresAt.toISOString(),
  });
  if (error) return { kind: "invalid" };
  return { kind: "captured", token, expiresAt };
}

// ---------------------------------------------------------------- step 2

/**
 * One mailbox, one identity: Gmail ignores dots and anything after "+", and
 * most providers ignore "+tag". Used to spot a second account for the same
 * person (held for review, not counted).
 */
export function canonicalEmail(email: string): string {
  const [rawLocal, rawDomain] = email.trim().toLowerCase().split("@");
  if (!rawLocal || !rawDomain) return email.trim().toLowerCase();
  const domain = rawDomain === "googlemail.com" ? "gmail.com" : rawDomain;
  let local = rawLocal.split("+")[0]!;
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

type LiveVisit = {
  id: string;
  code_id: string;
  converted_member_id: string | null;
};

/** The visit behind a referral cookie, if it is still within its 30 days. */
async function liveVisit(token: string | null): Promise<LiveVisit | null> {
  if (!token) return null;
  const { data } = await getSupabaseAdmin()
    .from("referral_visits")
    .select("id, code_id, outcome, expires_at, converted_member_id")
    .eq("token_hash", sha256(token))
    .maybeSingle();
  if (!data || data.outcome !== "captured" || !data.expires_at) return null;
  if (Date.parse(data.expires_at) <= Date.now()) return null;
  return data;
}

/** First name only: all a new visitor is shown about the leader. */
function firstName(fullName: string | null | undefined): string | null {
  const f = fullName?.trim().split(/\s+/)[0];
  return f || null;
}

/**
 * For the sign-up pages: who invited this visitor, if their browser carries
 * a live referral from a member whose link still works. Null otherwise.
 */
export async function pendingInvite(
  token: string | null,
): Promise<{ leaderFirstName: string } | null> {
  const visit = await liveVisit(token);
  if (!visit || visit.converted_member_id) return null;
  const admin = getSupabaseAdmin();
  const { data: code } = await admin
    .from("referral_codes")
    .select("code, member_id, status")
    .eq("id", visit.code_id)
    .maybeSingle();
  if (!code || code.status !== "active") return null;
  const { data: profile } = await admin
    .from("profiles")
    .select("full_name")
    .eq("member_id", code.member_id)
    .maybeSingle();
  const name = firstName(profile?.full_name);
  return name ? { leaderFirstName: name } : null;
}

/** Every other account whose mailbox is the same person's (canonical match). */
async function sameMailboxExists(
  memberId: string,
  email: string,
): Promise<boolean> {
  const target = canonicalEmail(email);
  // Only addresses that can have variants need the full scan.
  const lower = email.trim().toLowerCase();
  const domain = lower.split("@")[1] ?? "";
  if (target === lower && domain !== "gmail.com" && domain !== "googlemail.com")
    return false;
  const admin = getSupabaseAdmin();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error || !data?.users?.length) return false;
    for (const u of data.users) {
      if (u.id !== memberId && u.email && canonicalEmail(u.email) === target)
        return true;
    }
    if (data.users.length < 1000) return false;
  }
  return false;
}

export type AttributionOutcome =
  | {
      attributed: false;
      reason: "no_referral" | "code_unavailable" | "self_referral" | "error";
    }
  | {
      attributed: true;
      referrerId: string;
      status: "active" | "under_review";
      flags: string[];
    };

/**
 * Record who referred a member who just signed up. Called by the sign-up
 * routes right after the account is created, with the referral cookie. The
 * server finds the leader from its own visit record; the browser only holds a
 * random token. First referral wins: an existing attribution is never
 * overwritten. Suspicious sign-ups are kept but held for review:
 *   repeat_device       this browser's referral already produced an account
 *   possible_duplicate  another account exists for the same mailbox
 * Never throws: a referral problem must never break sign-up.
 */
export async function attributeSignup(input: {
  memberId: string;
  email: string;
  token: string | null;
}): Promise<AttributionOutcome> {
  try {
    const visit = await liveVisit(input.token);
    if (!visit) return { attributed: false, reason: "no_referral" };

    const admin = getSupabaseAdmin();
    const { data: code } = await admin
      .from("referral_codes")
      .select("id, code, member_id, status")
      .eq("id", visit.code_id)
      .maybeSingle();
    if (!code || code.status !== "active")
      return { attributed: false, reason: "code_unavailable" };
    if (!(await canRefer(code.member_id)))
      return { attributed: false, reason: "code_unavailable" };

    // Self-referral: the referrer's own account or mailbox.
    const { data: referrer } = await admin.auth.admin.getUserById(
      code.member_id,
    );
    const referrerEmail = referrer?.user?.email ?? "";
    if (
      code.member_id === input.memberId ||
      (referrerEmail &&
        canonicalEmail(referrerEmail) === canonicalEmail(input.email))
    ) {
      await writeAudit({
        actorId: null,
        action: "referral.self_referral_blocked",
        targetType: "member",
        targetId: input.memberId,
        metadata: { code: code.code },
      });
      return { attributed: false, reason: "self_referral" };
    }

    const flags: string[] = [];
    if (visit.converted_member_id) flags.push("repeat_device");
    if (await sameMailboxExists(input.memberId, input.email))
      flags.push("possible_duplicate");
    const status = flags.length ? "under_review" : "active";

    const { data: row, error } = await admin
      .from("referral_attributions")
      .upsert(
        {
          referred_member_id: input.memberId,
          referrer_member_id: code.member_id,
          code_id: code.id,
          visit_id: visit.id,
          method: "link",
          status,
          flags,
        },
        { onConflict: "referred_member_id", ignoreDuplicates: true },
      )
      .select("id")
      .maybeSingle();
    if (error) return { attributed: false, reason: "error" };
    // Already attributed (never overwritten).
    if (!row) return { attributed: false, reason: "no_referral" };

    await admin.from("referral_events").upsert(
      {
        attribution_id: row.id,
        referred_member_id: input.memberId,
        event: "registered",
        source: "signup",
      },
      { onConflict: "attribution_id,event", ignoreDuplicates: true },
    );
    if (!visit.converted_member_id) {
      await admin
        .from("referral_visits")
        .update({
          converted_member_id: input.memberId,
          converted_at: new Date().toISOString(),
        })
        .eq("id", visit.id);
    }
    await writeAudit({
      actorId: null,
      action: "referral.attributed",
      targetType: "member",
      targetId: input.memberId,
      metadata: {
        referrer: code.member_id,
        code: code.code,
        status,
        flags,
      },
    });
    return { attributed: true, referrerId: code.member_id, status, flags };
  } catch (err) {
    console.error("attributeSignup failed", err);
    return { attributed: false, reason: "error" };
  }
}

/** Read the referral cookie from a raw request (route handlers). */
export function referralTokenFrom(request: Request): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === REFERRAL_COOKIE) return decodeURIComponent(v.join("="));
  }
  return null;
}
