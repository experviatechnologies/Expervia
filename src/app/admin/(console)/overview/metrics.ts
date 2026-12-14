import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdmin } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import { applyRange, inRange, type DateRange } from "@/lib/eten/date-range";

/**
 * Overview analytics data layer (Phase 2, step 2.1). One call fetches every
 * figure the admin dashboard home shows, via service_role (the page is already
 * operations-gated). Steps 2.2 and 2.3 render these as cards, an activity feed
 * and charts.
 *
 * Accuracy notes:
 *   - Member figures EXCLUDE the operations/staff accounts (role = operations),
 *     so "Total members" reflects the real community, not our own logins.
 *   - "Active" = has signed in at least once (claimed + not suspended).
 *     "Active (30d)" is true recency, read from auth.users.last_sign_in_at.
 *   - The growth chart's "new per month" bars count only self-serve sign-ups.
 *     Migrated legacy members were provisioned in bulk, so dating them by their
 *     account-creation time would invent a huge phantom spike in the migration
 *     month. They still count toward the cumulative total line (they are real
 *     members), which is why the line can step up more than the bars.
 *
 * Date range (?range=…): activity figures follow the chosen range: new
 * sign-ups, members who signed in, the growth chart's buckets, the
 * verification funnel, KYC and the activity feed. Snapshot figures (total
 * members, pods, certs waiting for review, installed app) always show today.
 * "Signed in during the range" is read from each member's LAST sign-in, so a
 * custom range in the past only counts members who have not signed in since.
 *
 * The verification funnel is certification-based for now. Member identity &
 * address (KYC) verification arrives in Phase 6 and will feed this too.
 */

export type OverviewMetrics = {
  counts: {
    totalMembers: number;
    activeMembers: number;
    activeLast30: number;
    suspendedMembers: number;
    multiPodMembers: number;
    podCount: number;
    certsToReview: number;
    openReports: number;
    posts: number;
    comments: number;
  };
  /** Activity inside the chosen date range. */
  period: {
    /** Self-serve sign-ups in the range (migrated members excluded). */
    newMembers: number;
    /** Real members whose last sign-in falls inside the range. */
    signedIn: number;
  };
  growth: { label: string; added: number; cumulative: number }[];
  /** What one growth bucket covers, for chart copy. */
  growthUnit: "day" | "week" | "month";
  pods: { name: string; members: number }[];
  verification: {
    submitted: number;
    pending: number;
    verified: number;
    rejected: number;
  };
  kyc: {
    identityVerified: number;
    addressVerified: number;
    pending: number;
  };
  recentActivity: {
    id: string;
    action: string;
    actorName: string | null;
    targetType: string | null;
    createdAt: string;
  }[];
};

/** Last `n` calendar months as [start, end) windows, oldest first. */
function monthBuckets(n: number) {
  const now = new Date();
  const buckets: { label: string; start: number; end: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    buckets.push({
      label: start.toLocaleString("en-US", { month: "short" }),
      start: start.getTime(),
      end: end.getTime(),
    });
  }
  return buckets;
}

const DAY_MS = 86_400_000;

function dayLabel(t: number) {
  return new Date(t).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/**
 * Growth-chart buckets for a date range: daily up to a month, weekly up to
 * ~4 months, monthly beyond. "All time" keeps the last 8 calendar months.
 */
function rangeBuckets(range: DateRange): {
  unit: "day" | "week" | "month";
  buckets: { label: string; start: number; end: number }[];
} {
  if (!range.start) return { unit: "month", buckets: monthBuckets(8) };
  const start = range.start.getTime();
  const end = (range.end ?? new Date()).getTime();
  const days = Math.max(1, Math.ceil((end - start) / DAY_MS));

  if (days <= 120) {
    const step = days <= 31 ? DAY_MS : 7 * DAY_MS;
    const buckets: { label: string; start: number; end: number }[] = [];
    for (let t = start; t < end; t += step) {
      buckets.push({
        label: dayLabel(t),
        start: t,
        end: Math.min(t + step, end),
      });
    }
    return { unit: days <= 31 ? "day" : "week", buckets };
  }

  const buckets: { label: string; start: number; end: number }[] = [];
  const first = new Date(start);
  let y = first.getUTCFullYear();
  let m = first.getUTCMonth();
  for (;;) {
    const mStart = Date.UTC(y, m, 1);
    if (mStart >= end) break;
    const mEnd = Date.UTC(y, m + 1, 1);
    buckets.push({
      label: new Date(mStart).toLocaleString("en-US", {
        month: "short",
        ...(m === 0 ? { year: "2-digit" } : {}),
        timeZone: "UTC",
      }),
      start: Math.max(mStart, start),
      end: Math.min(mEnd, end),
    });
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  return { unit: "month", buckets };
}

/** member id -> auth last_sign_in_at (ISO or null), paginated across all users. */
async function lastSignInById(
  admin: SupabaseClient,
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error || !data?.users?.length) break;
    for (const u of data.users) map.set(u.id, u.last_sign_in_at ?? null);
    if (data.users.length < 1000) break;
  }
  return map;
}

export async function getOverviewMetrics(
  range: DateRange,
): Promise<OverviewMetrics> {
  const admin = getSupabaseAdmin();
  const head = { count: "exact" as const, head: true };
  const now = Date.now();
  const THIRTY_DAYS_MS = 30 * 86_400_000;

  const [
    { data: memberRows },
    posts,
    comments,
    certsSubmitted,
    certsPending,
    certsInReview,
    certsVerified,
    certsRejected,
    openReports,
    idVerified,
    addrVerified,
    kycPending,
    { data: podRows },
    { data: membershipRows },
    { data: auditRows },
  ] = await Promise.all([
    // Pull members once and derive every member figure client-side so the
    // operations/staff accounts can be excluded consistently everywhere.
    fetchAllRows((a, b) =>
      admin
        .from("members")
        .select("id, role, status, origin, claimed_at, created_at")
        .order("id")
        .range(a, b),
    ),
    admin.from("posts").select("*", head).eq("is_removed", false),
    admin.from("comments").select("*", head).eq("is_removed", false),
    // Funnel counts follow the range (by submission date); certsPending is
    // the live review queue and stays a snapshot.
    applyRange(admin.from("certifications").select("*", head), range),
    admin
      .from("certifications")
      .select("*", head)
      .eq("verification_status", "unverified"),
    applyRange(
      admin
        .from("certifications")
        .select("*", head)
        .eq("verification_status", "unverified"),
      range,
    ),
    applyRange(
      admin
        .from("certifications")
        .select("*", head)
        .eq("verification_status", "verified"),
      range,
    ),
    applyRange(
      admin
        .from("certifications")
        .select("*", head)
        .eq("verification_status", "rejected"),
      range,
    ),
    admin.from("reports").select("*", head).eq("status", "open"),
    applyRange(
      admin
        .from("member_verifications")
        .select("*", head)
        .eq("kind", "identity")
        .eq("status", "verified"),
      range,
    ),
    applyRange(
      admin
        .from("member_verifications")
        .select("*", head)
        .eq("kind", "address")
        .eq("status", "verified"),
      range,
    ),
    applyRange(
      admin
        .from("member_verifications")
        .select("*", head)
        .eq("status", "unverified"),
      range,
    ),
    admin.from("pods").select("id, name, is_main").order("name"),
    fetchAllRows((a, b) =>
      admin
        .from("pod_memberships")
        .select("pod_id, member_id")
        .order("id")
        .range(a, b),
    ),
    applyRange(
      admin
        .from("audit_log")
        .select("id, action, target_type, created_at, actor_id"),
      range,
    )
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  // Real community = everyone except our own operations/staff logins.
  const members = (memberRows ?? []).filter((m) => m.role !== "operations");
  const totalMembers = members.length;
  const suspendedMembers = members.filter(
    (m) => m.status === "suspended",
  ).length;

  // True recency: how many real members actually signed in within 30 days.
  const lastSignIn = await lastSignInById(admin);
  // "Signed in" means they actually signed in: an account staff activated
  // by hand doesn't count until its owner signs in (14 Dec 2026).
  const activeMembers = members.filter(
    (m) => m.status === "active" && m.claimed_at && lastSignIn.get(m.id),
  ).length;
  const memberIdSet = new Set(members.map((m) => m.id));
  let activeLast30 = 0;
  let signedInInRange = 0;
  for (const [id, ts] of lastSignIn) {
    if (!memberIdSet.has(id) || !ts) continue;
    if (now - Date.parse(ts) <= THIRTY_DAYS_MS) activeLast30 += 1;
    if (inRange(range, ts)) signedInInRange += 1;
  }

  // Per-pod counts + how many members belong to more than one pod.
  const podCounts = new Map<string, number>();
  const perMember = new Map<string, number>();
  for (const m of membershipRows ?? []) {
    podCounts.set(m.pod_id, (podCounts.get(m.pod_id) ?? 0) + 1);
    perMember.set(m.member_id, (perMember.get(m.member_id) ?? 0) + 1);
  }
  let multiPodMembers = 0;
  for (const count of perMember.values()) if (count > 1) multiPodMembers += 1;

  const pods = (podRows ?? [])
    .filter((p) => !p.is_main)
    .map((p) => ({ name: p.name, members: podCounts.get(p.id) ?? 0 }))
    .sort((a, b) => b.members - a.members);

  // Member growth over the chosen range (last 8 months for all time).
  // Bars = new self-serve sign-ups
  // (migrated legacy members excluded so the import month isn't a phantom
  // spike). Line = cumulative real membership (migrated included, since they
  // are real members — this is why the line can rise faster than the bars).
  const { unit: growthUnit, buckets } = rangeBuckets(range);
  const parse = (iso: string) => new Date(iso).getTime();
  const addedTimes = members
    .filter((m) => m.origin !== "migrated")
    .map((m) => parse(m.created_at))
    .filter((t) => !Number.isNaN(t));
  const allTimes = members
    .map((m) => parse(m.created_at))
    .filter((t) => !Number.isNaN(t));
  const growth = buckets.map((b) => ({
    label: b.label,
    added: addedTimes.filter((t) => t >= b.start && t < b.end).length,
    cumulative: allTimes.filter((t) => t < b.end).length,
  }));

  const newMembers = addedTimes.filter((t) => inRange(range, t)).length;

  // Resolve actor names for the recent-activity feed.
  const actorIds = [
    ...new Set((auditRows ?? []).map((a) => a.actor_id).filter(Boolean)),
  ] as string[];
  const nameById = new Map<string, string>();
  if (actorIds.length) {
    const { data: names } = await admin
      .from("profiles")
      .select("member_id, full_name")
      .in("member_id", actorIds);
    for (const n of names ?? []) nameById.set(n.member_id, n.full_name);
  }
  const recentActivity = (auditRows ?? []).map((a) => ({
    id: a.id,
    action: a.action,
    actorName: a.actor_id ? (nameById.get(a.actor_id) ?? null) : null,
    targetType: a.target_type,
    createdAt: a.created_at,
  }));

  return {
    counts: {
      totalMembers,
      activeMembers,
      activeLast30,
      suspendedMembers,
      multiPodMembers,
      podCount: pods.length,
      certsToReview: certsPending.count ?? 0,
      openReports: openReports.count ?? 0,
      posts: posts.count ?? 0,
      comments: comments.count ?? 0,
    },
    period: { newMembers, signedIn: signedInInRange },
    growth,
    growthUnit,
    pods,
    verification: {
      submitted: certsSubmitted.count ?? 0,
      pending: certsInReview.count ?? 0,
      verified: certsVerified.count ?? 0,
      rejected: certsRejected.count ?? 0,
    },
    kyc: {
      identityVerified: idVerified.count ?? 0,
      addressVerified: addrVerified.count ?? 0,
      pending: kycPending.count ?? 0,
    },
    recentActivity,
  };
}

export type AppInstallStats = {
  /** Members who installed or opened the app on at least one device. */
  members: number;
  byPlatform: { android: number; ios: number; desktop: number; other: number };
  /** Members who opened the installed app in the last 7 days. */
  activeLast7: number;
};

/**
 * Installed-app adoption (PWA phase 3) from public.app_installs. Returns null
 * when the table isn't there yet (migration 61 not run).
 */
export async function getAppInstallStats(): Promise<AppInstallStats | null> {
  const admin = getSupabaseAdmin();
  const rows: {
    member_id: string;
    platform: string;
    last_opened_at: string | null;
  }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("app_installs")
      .select("member_id, platform, last_opened_at")
      .range(from, from + 999);
    if (error) return null;
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const byPlatform = { android: 0, ios: 0, desktop: 0, other: 0 };
  const members = new Set<string>();
  const active = new Set<string>();
  for (const r of rows) {
    members.add(r.member_id);
    const key = r.platform as keyof typeof byPlatform;
    byPlatform[key in byPlatform ? key : "other"] += 1;
    if (r.last_opened_at && Date.parse(r.last_opened_at) >= weekAgo) {
      active.add(r.member_id);
    }
  }
  return { members: members.size, byPlatform, activeLast7: active.size };
}
