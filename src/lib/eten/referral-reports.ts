import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import { inRange, type DateRange } from "@/lib/eten/date-range";
import {
  REFERRAL_STAGES,
  podLeaderIds,
  referralUrl,
  type ReferralStage,
} from "@/lib/eten/referrals";

/**
 * Referral figures for Pod Leaders (step 4) and admins (step 5).
 *
 * Counting rules:
 *   - People are counted in the period they SIGNED UP through a link (cohort);
 *     each later stage counts if they have reached it by now.
 *   - Only 'active' referrals count. 'under_review' is shown separately and
 *     'void' is left out entirely.
 *   - An "active referral" (the leaderboard measure) is someone who has signed
 *     in themselves, completed their details and joined a specialist pod.
 */

const STAGE_INDEX = new Map<string, number>(
  REFERRAL_STAGES.map((s, i) => [s.key, i]),
);
export const ACTIVE_REFERRAL_STAGES: ReferralStage[] = [
  "activated",
  "details_completed",
  "pod_joined",
];

type AttributionRow = {
  id: string;
  referred_member_id: string;
  referrer_member_id: string;
  steward_member_id: string | null;
  status: "active" | "under_review" | "void";
  flags: string[];
  attributed_at: string;
};
type EventRow = { attribution_id: string; event: string; event_at: string };

// ------------------------------------------------------------ needs attention

/** Days someone can sit at one step before their steward is prompted. */
export const ATTENTION_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;

/**
 * Why a person needs their steward's help, or null. Someone needs attention
 * when they have been stuck at one step for ATTENTION_DAYS or more and nobody
 * has checked in on them in that time. People who are through the first three
 * steps (an active referral) never need attention.
 */
export function attentionReason(
  times: Map<string, string>,
  signedUpAt: string,
  lastCheckInAt: string | null,
  now = Date.now(),
): string | null {
  const old = (iso: string | undefined) =>
    !!iso && now - new Date(iso).getTime() >= ATTENTION_DAYS * DAY;
  let reason: string | null = null;
  if (!times.has("activated")) {
    if (old(signedUpAt)) reason = "Hasn't signed in yet";
  } else if (!times.has("details_completed")) {
    if (old(times.get("activated"))) reason = "Details not finished";
  } else if (!times.has("pod_joined")) {
    if (old(times.get("details_completed"))) reason = "Hasn't joined a pod";
  }
  if (!reason) return null;
  if (lastCheckInAt && !old(lastCheckInAt)) return null;
  return reason;
}

export type CheckIn = {
  kind: "check_in" | "note";
  body: string;
  at: string;
  author: string;
};

export type FunnelCounts = Record<ReferralStage, number> & {
  underReview: number;
  activeReferrals: number;
};

function emptyFunnel(): FunnelCounts {
  const f = { underReview: 0, activeReferrals: 0 } as FunnelCounts;
  for (const s of REFERRAL_STAGES) f[s.key] = 0;
  return f;
}

function isActiveReferral(stages: Set<string>): boolean {
  return ACTIVE_REFERRAL_STAGES.every((s) => stages.has(s));
}

/** The furthest stage reached (stages can arrive out of order). */
export function furthestStage(stages: Set<string>): ReferralStage {
  let best: ReferralStage = "registered";
  let bestIdx = 0;
  for (const s of stages) {
    const i = STAGE_INDEX.get(s);
    if (i !== undefined && i > bestIdx) {
      best = s as ReferralStage;
      bestIdx = i;
    }
  }
  return best;
}

async function loadAttributions(filter?: {
  referrerId?: string;
  /** Referred by OR looked after by this member (a session id, a uuid). */
  involving?: string;
}): Promise<AttributionRow[]> {
  const admin = getSupabaseAdmin();
  const { data, error } = await fetchAllRows<AttributionRow>((a, b) => {
    let q = admin
      .from("referral_attributions")
      .select(
        "id, referred_member_id, referrer_member_id, steward_member_id, status, flags, attributed_at",
      )
      .neq("status", "void");
    if (filter?.referrerId) q = q.eq("referrer_member_id", filter.referrerId);
    if (filter?.involving)
      q = q.or(
        `referrer_member_id.eq.${filter.involving},steward_member_id.eq.${filter.involving}`,
      );
    return q.order("attributed_at").order("id").range(a, b);
  });
  if (error) throw new Error(error.message);
  return data;
}

/** Stage -> when it was reached, per referral. */
async function loadStageTimes(
  attributionIds: string[],
): Promise<Map<string, Map<string, string>>> {
  const out = new Map<string, Map<string, string>>();
  const admin = getSupabaseAdmin();
  for (let i = 0; i < attributionIds.length; i += 200) {
    const { data, error } = await admin
      .from("referral_events")
      .select("attribution_id, event, event_at")
      .in("attribution_id", attributionIds.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const e of (data ?? []) as EventRow[]) {
      const m = out.get(e.attribution_id) ?? new Map<string, string>();
      m.set(e.event, e.event_at);
      out.set(e.attribution_id, m);
    }
  }
  return out;
}

async function loadStages(
  attributionIds: string[],
): Promise<Map<string, Set<string>>> {
  const times = await loadStageTimes(attributionIds);
  return new Map([...times].map(([id, m]) => [id, new Set(m.keys())]));
}

/** Check-ins per referral, newest first. */
async function loadCheckIns(
  attributionIds: string[],
): Promise<Map<string, (CheckIn & { authorId: string | null })[]>> {
  const out = new Map<string, (CheckIn & { authorId: string | null })[]>();
  const admin = getSupabaseAdmin();
  const rows: {
    attribution_id: string;
    author_id: string | null;
    kind: CheckIn["kind"];
    body: string;
    created_at: string;
  }[] = [];
  for (let i = 0; i < attributionIds.length; i += 200) {
    const { data, error } = await admin
      .from("referral_check_ins")
      .select("attribution_id, author_id, kind, body, created_at")
      .in("attribution_id", attributionIds.slice(i, i + 200))
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as typeof rows));
  }
  const authors = await namesFor([
    ...new Set(rows.map((r) => r.author_id).filter((x): x is string => !!x)),
  ]);
  for (const r of rows) {
    const list = out.get(r.attribution_id) ?? [];
    list.push({
      kind: r.kind,
      body: r.body,
      at: r.created_at,
      author: r.author_id
        ? (authors.get(r.author_id) ?? "ETEN member")
        : "ETEN team",
      authorId: r.author_id,
    });
    out.set(r.attribution_id, list);
  }
  return out;
}

async function namesFor(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const admin = getSupabaseAdmin();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await admin
      .from("profiles")
      .select("member_id, full_name")
      .in("member_id", ids.slice(i, i + 200));
    for (const p of data ?? [])
      out.set(p.member_id, (p.full_name as string | null) ?? "ETEN member");
  }
  return out;
}

function tally(
  rows: AttributionRow[],
  stages: Map<string, Set<string>>,
): FunnelCounts {
  const f = emptyFunnel();
  for (const r of rows) {
    if (r.status === "under_review") {
      f.underReview += 1;
      continue;
    }
    const s = stages.get(r.id) ?? new Set<string>();
    s.add("registered");
    for (const st of REFERRAL_STAGES) if (s.has(st.key)) f[st.key] += 1;
    if (isActiveReferral(s)) f.activeReferrals += 1;
  }
  return f;
}

// ---------------------------------------------------------------- leader view

export type MyReferral = {
  attributionId: string;
  name: string;
  signedUpAt: string;
  stage: ReferralStage;
  stages: ReferralStage[];
  underReview: boolean;
  /** Why they need help now, or null. */
  attention: string | null;
  /** This leader looks after them and can log check-ins. */
  isSteward: boolean;
  referredByMe: boolean;
  /** Set when someone else looks after them, or referred them. */
  stewardName: string | null;
  /** Nobody looks after them yet (no Pod Leader in their pod so far). */
  waitingForSteward: boolean;
  referrerName: string | null;
  checkIns: CheckIn[];
};

export type MyReferrals = {
  code: {
    code: string;
    status: "active" | "suspended";
    /** Paused automatically because they no longer lead a pod. */
    roleRemoved: boolean;
    url: string;
    mentorshipUrl: string;
  } | null;
  /** The leader's credit, for the chosen period. */
  funnel: FunnelCounts;
  /** Everyone they referred or look after, whatever the period. */
  people: MyReferral[];
};

export type ReferralSummary = {
  code: string;
  status: "active" | "suspended";
  /** Paused automatically (account not active, or the old leader rule). */
  autoPaused: boolean;
  url: string;
  signedUp: number;
  activeReferrals: number;
  underReview: number;
};

/**
 * The dashboard card: the member's own link and all-time counts of the
 * people they referred (credit = referred by). Null if they have no link.
 */
export async function getReferralSummary(
  memberId: string,
): Promise<ReferralSummary | null> {
  const admin = getSupabaseAdmin();
  const { data: code } = await admin
    .from("referral_codes")
    .select("code, status, status_reason")
    .eq("member_id", memberId)
    .maybeSingle();
  if (!code) return null;

  const rows = await loadAttributions({ referrerId: memberId });
  const f = tally(rows, await loadStages(rows.map((r) => r.id)));
  return {
    code: code.code,
    status: code.status,
    autoPaused:
      code.status === "suspended" &&
      (code.status_reason === "Pod Leader role removed" ||
        code.status_reason === "Account not active"),
    url: referralUrl(code.code),
    signedUp: f.registered,
    activeReferrals: f.activeReferrals,
    underReview: f.underReview,
  };
}

/**
 * Everything the "My referrals" page shows. The leader is always the signed-in
 * member (passed in by the page from the session), never a request parameter.
 * Figures follow the date filter (credit = referred by); the people list is
 * everyone they referred or now look after, so nobody drops out of sight.
 */
export async function getMyReferrals(
  memberId: string,
  range: DateRange,
): Promise<MyReferrals> {
  const admin = getSupabaseAdmin();
  const { data: code } = await admin
    .from("referral_codes")
    .select("code, status, status_reason")
    .eq("member_id", memberId)
    .maybeSingle();

  const rows = await loadAttributions({ involving: memberId });
  const credited = rows.filter(
    (r) => r.referrer_member_id === memberId && inRange(range, r.attributed_at),
  );
  const ids = rows.map((r) => r.id);
  const [times, checkIns, names] = await Promise.all([
    loadStageTimes(ids),
    loadCheckIns(ids),
    namesFor([
      ...new Set(
        rows.flatMap((r) => [
          r.referred_member_id,
          r.referrer_member_id,
          ...(r.steward_member_id ? [r.steward_member_id] : []),
        ]),
      ),
    ]),
  ]);
  const stages = new Map(
    [...times].map(([id, m]) => [id, new Set(m.keys())] as const),
  );

  const people: MyReferral[] = rows
    .map((r) => {
      const t = times.get(r.id) ?? new Map<string, string>();
      const s = new Set(t.keys());
      s.add("registered");
      const isSteward = r.steward_member_id === memberId;
      const notes = checkIns.get(r.id) ?? [];
      return {
        attributionId: r.id,
        name: names.get(r.referred_member_id) ?? "ETEN member",
        signedUpAt: r.attributed_at,
        stage: furthestStage(s),
        stages: REFERRAL_STAGES.map((x) => x.key).filter((k) => s.has(k)),
        underReview: r.status === "under_review",
        attention:
          isSteward && r.status === "active"
            ? attentionReason(t, r.attributed_at, notes[0]?.at ?? null)
            : null,
        isSteward,
        referredByMe: r.referrer_member_id === memberId,
        stewardName:
          !isSteward && r.steward_member_id
            ? (names.get(r.steward_member_id) ?? "Pod Leader")
            : null,
        // Referred by a member (SQL 108): a Pod Leader is assigned once the
        // person is in a pod that has one.
        waitingForSteward: !r.steward_member_id,
        referrerName:
          r.referrer_member_id !== memberId
            ? (names.get(r.referrer_member_id) ?? "ETEN member")
            : null,
        // The current steward sees the person's history, including notes
        // from an earlier steward, so a handover keeps its context.
        checkIns: isSteward
          ? notes
              .slice(0, 5)
              .map(({ kind, body, at, author }) => ({ kind, body, at, author }))
          : [],
      };
    })
    .sort(
      (a, b) =>
        Number(!!b.attention) - Number(!!a.attention) ||
        b.signedUpAt.localeCompare(a.signedUpAt),
    );

  return {
    code: code
      ? {
          code: code.code,
          status: code.status,
          roleRemoved:
            code.status === "suspended" &&
            code.status_reason === "Pod Leader role removed",
          url: referralUrl(code.code),
          mentorshipUrl: `${referralUrl(code.code)}?to=mentorship`,
        }
      : null,
    funnel: tally(credited, stages),
    people,
  };
}

// ---------------------------------------------------------------- leaderboard

export type LeaderboardRow = {
  rank: number;
  memberId: string;
  name: string;
  pods: string[];
  signedUp: number;
  activeReferrals: number;
  /** Top referrers only: this person currently leads a pod. */
  isLeader?: boolean;
};

/** Shared ranks: ties (same active referrals and sign-ups) share a rank. */
function rankRows(table: LeaderboardRow[]): LeaderboardRow[] {
  table.sort(
    (a, b) =>
      b.activeReferrals - a.activeReferrals ||
      b.signedUp - a.signedUp ||
      a.name.localeCompare(b.name),
  );
  let prev: LeaderboardRow | null = null;
  table.forEach((row, i) => {
    row.rank =
      prev &&
      prev.activeReferrals === row.activeReferrals &&
      prev.signedUp === row.signedUp
        ? prev.rank
        : i + 1;
    prev = row;
  });
  return table;
}

export type TopReferrers = {
  rows: LeaderboardRow[];
  /** The viewer's own row when they are outside the top list. */
  me: LeaderboardRow | null;
};

export const TOP_REFERRERS = 10;

/**
 * Top referrers across ETEN, members and Pod Leaders alike (management
 * decision, 26 Dec 2026), for the chosen period: everyone with at least one
 * counted sign-up, ranked like the Pod Leader board. Names and counts only.
 */
export async function getTopReferrers(
  range: DateRange,
  viewerId?: string,
): Promise<TopReferrers> {
  const rows = (await loadAttributions()).filter((r) =>
    inRange(range, r.attributed_at),
  );
  if (rows.length === 0) return { rows: [], me: null };
  const stages = await loadStages(rows.map((r) => r.id));

  const byReferrer = new Map<string, AttributionRow[]>();
  for (const r of rows)
    byReferrer.set(r.referrer_member_id, [
      ...(byReferrer.get(r.referrer_member_id) ?? []),
      r,
    ]);
  const ids = [...byReferrer.keys()];
  const [names, leaders] = await Promise.all([namesFor(ids), podLeaderIds()]);

  const table = rankRows(
    ids
      .map((id) => {
        const f = tally(byReferrer.get(id) ?? [], stages);
        return {
          rank: 0,
          memberId: id,
          name: names.get(id) ?? "ETEN member",
          pods: [],
          signedUp: f.registered,
          activeReferrals: f.activeReferrals,
          isLeader: leaders.has(id),
        };
      })
      .filter((r) => r.signedUp > 0),
  );
  const top = table.slice(0, TOP_REFERRERS);
  const mine = viewerId
    ? (table.find((r) => r.memberId === viewerId) ?? null)
    : null;
  return {
    rows: top,
    me: mine && !top.some((r) => r.memberId === viewerId) ? mine : null,
  };
}

/**
 * Every current Pod Leader with a working link (members' links, SQL 107,
 * don't put them on this board), ranked by active referrals, then
 * by sign-ups; ties share a rank. Visible to admins and to Pod Leaders
 * (management decision, 14 Dec 2026). Shows names and counts only.
 */
export async function getLeaderboard(
  range: DateRange,
): Promise<LeaderboardRow[]> {
  const admin = getSupabaseAdmin();
  const current = [...(await podLeaderIds())];
  if (current.length === 0) return [];
  const { data: codes } = await admin
    .from("referral_codes")
    .select("member_id")
    .eq("status", "active")
    .in("member_id", current);
  const leaderIds = (codes ?? []).map((c) => c.member_id as string);
  if (leaderIds.length === 0) return [];

  const [rows, names, { data: led }] = await Promise.all([
    loadAttributions(),
    namesFor(leaderIds),
    admin
      .from("pod_memberships")
      .select("member_id, pods(name, is_main)")
      .in("member_id", leaderIds)
      .in("role_in_pod", ["lead", "co_lead"]),
  ]);
  const inPeriod = rows.filter((r) => inRange(range, r.attributed_at));
  const stages = await loadStages(inPeriod.map((r) => r.id));

  const podsOf = new Map<string, string[]>();
  for (const l of (led ?? []) as unknown as {
    member_id: string;
    pods: { name: string; is_main: boolean } | null;
  }[]) {
    if (!l.pods || l.pods.is_main) continue;
    podsOf.set(l.member_id, [...(podsOf.get(l.member_id) ?? []), l.pods.name]);
  }

  const byLeader = new Map<string, AttributionRow[]>();
  for (const r of inPeriod) {
    byLeader.set(r.referrer_member_id, [
      ...(byLeader.get(r.referrer_member_id) ?? []),
      r,
    ]);
  }

  const table = leaderIds.map((id) => {
    const f = tally(byLeader.get(id) ?? [], stages);
    return {
      rank: 0,
      memberId: id,
      name: names.get(id) ?? "Pod Leader",
      pods: (podsOf.get(id) ?? []).sort(),
      signedUp: f.registered,
      activeReferrals: f.activeReferrals,
    };
  });
  return rankRows(table);
}

// ---------------------------------------------------------------- admin view

export type AdminReferralRecord = {
  id: string;
  referredId: string;
  referredName: string;
  referredEmail: string;
  referrerId: string;
  referrerName: string;
  stewardId: string | null;
  stewardName: string | null;
  attention: string | null;
  lastCheckInAt: string | null;
  checkIns: number;
  method: "link" | "manual";
  status: "active" | "under_review" | "void";
  flags: string[];
  signedUpAt: string;
  stage: ReferralStage;
  stages: ReferralStage[];
  reviewReason: string | null;
};

export type AdminLeaderRow = {
  memberId: string;
  name: string;
  /** Currently leads a pod (else a member, or a former leader). */
  isLeader: boolean;
  codeId: string;
  code: string;
  codeStatus: "active" | "suspended";
  codeStatusReason: string | null;
  visits: number;
  signedUp: number;
  activeReferrals: number;
  underReview: number;
};

export type AdminReferrals = {
  totals: FunnelCounts & { visits: number };
  /** Pod Leaders, former leaders, and members whose link was used. */
  leaders: AdminLeaderRow[];
  /** Members' (non-leader) links: how many exist, how many were used. */
  memberLinks: { total: number; used: number };
  records: AdminReferralRecord[];
  review: AdminReferralRecord[];
  /** Everyone needing their steward's help now, whatever the period. */
  attention: AdminReferralRecord[];
  /** Current Pod Leaders, for the reassign and manual-credit pickers. */
  leaderOptions: { id: string; name: string; code: string }[];
};

async function emailsById(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const admin = getSupabaseAdmin();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error || !data?.users?.length) break;
    for (const u of data.users) out.set(u.id, u.email ?? "");
    if (data.users.length < 1000) break;
  }
  return out;
}

/**
 * Everything the admin Referrals page shows (operations only; the page
 * checks). Visits are counted by visit date, people by sign-up date (cohort).
 * The review queue shows every held referral, whatever its date.
 */
export async function getAdminReferrals(
  range: DateRange,
): Promise<AdminReferrals> {
  const admin = getSupabaseAdmin();
  const [codeRes, attrRes, visitRes, emails, leaderSet] = await Promise.all([
    // Every member has a code since SQL 107: page past the 1,000-row cap.
    fetchAllRows<{
      id: string;
      member_id: string;
      code: string;
      status: "active" | "suspended";
      status_reason: string | null;
    }>((a, b) =>
      admin
        .from("referral_codes")
        .select("id, member_id, code, status, status_reason")
        .order("id")
        .range(a, b),
    ),
    fetchAllRows<
      AttributionRow & {
        method: "link" | "manual";
        review_reason: string | null;
      }
    >((a, b) =>
      admin
        .from("referral_attributions")
        .select(
          "id, referred_member_id, referrer_member_id, steward_member_id, status, flags, attributed_at, method, review_reason",
        )
        .order("attributed_at", { ascending: false })
        .order("id")
        .range(a, b),
    ),
    fetchAllRows<{ code_id: string; visited_at: string }>((a, b) =>
      admin
        .from("referral_visits")
        .select("code_id, visited_at")
        .eq("outcome", "captured")
        .order("id")
        .range(a, b),
    ),
    emailsById(),
    podLeaderIds(),
  ]);
  if (attrRes.error) throw new Error(attrRes.error.message);
  if (codeRes.error) throw new Error(codeRes.error.message);
  const all = attrRes.data;
  const visits = (visitRes.data ?? []).filter((v) =>
    inRange(range, v.visited_at),
  );

  const allCodes = codeRes.data;
  // The leaders table: current Pod Leaders, plus anyone holding a PL- code
  // (a former leader) so their history stays visible.
  const codeRows = allCodes.filter(
    (c) => leaderSet.has(c.member_id) || c.code.startsWith("PL-"),
  );
  const ids = [
    ...new Set([
      ...codeRows.map((c) => c.member_id),
      ...all.map((r) => r.referred_member_id),
      ...all.map((r) => r.referrer_member_id),
      ...all.flatMap((r) => (r.steward_member_id ? [r.steward_member_id] : [])),
    ]),
  ];
  const [names, times, checkIns] = await Promise.all([
    namesFor(ids),
    loadStageTimes(all.map((r) => r.id)),
    loadCheckIns(all.map((r) => r.id)),
  ]);
  const stages = new Map(
    [...times].map(([id, m]) => [id, new Set(m.keys())] as const),
  );
  // Stewards must be current Pod Leaders with a working link.
  const activeLeaders = new Set(
    codeRows
      .filter((c) => c.status === "active" && leaderSet.has(c.member_id))
      .map((c) => c.member_id),
  );

  const toRecord = (r: (typeof all)[number]): AdminReferralRecord => {
    const t = times.get(r.id) ?? new Map<string, string>();
    const s = new Set(t.keys());
    s.add("registered");
    const notes = checkIns.get(r.id) ?? [];
    let attention =
      r.status === "active"
        ? attentionReason(t, r.attributed_at, notes[0]?.at ?? null)
        : null;
    // Someone still on their way in whose steward has stepped down needs a
    // new steward, whatever stage they are at. No steward at all is normal
    // until they are in a pod (SQL 108 assigns their Pod Leader then); in a
    // pod with no leader, an admin must pick one.
    if (r.status === "active" && !isActiveReferral(s)) {
      if (r.steward_member_id && !activeLeaders.has(r.steward_member_id))
        attention = "Needs a new steward";
      else if (!r.steward_member_id && s.has("pod_joined"))
        attention = "No Pod Leader in their pod";
    }
    return {
      stewardId: r.steward_member_id,
      stewardName: r.steward_member_id
        ? (names.get(r.steward_member_id) ?? "Pod Leader")
        : null,
      attention,
      lastCheckInAt: notes[0]?.at ?? null,
      checkIns: notes.length,
      id: r.id,
      referredId: r.referred_member_id,
      referredName: names.get(r.referred_member_id) ?? "ETEN member",
      referredEmail: emails.get(r.referred_member_id) ?? "",
      referrerId: r.referrer_member_id,
      referrerName: names.get(r.referrer_member_id) ?? "ETEN member",
      method: r.method,
      status: r.status,
      flags: r.flags ?? [],
      signedUpAt: r.attributed_at,
      stage: furthestStage(s),
      stages: REFERRAL_STAGES.map((x) => x.key).filter((k) => s.has(k)),
      reviewReason: r.review_reason,
    };
  };

  const inPeriod = all.filter((r) => inRange(range, r.attributed_at));
  const records = inPeriod.map(toRecord);
  const review = all.filter((r) => r.status === "under_review").map(toRecord);
  const attention = all
    .filter((r) => r.status === "active")
    .map(toRecord)
    .filter((r) => r.attention);

  const visitsByCode = new Map<string, number>();
  for (const v of visits)
    visitsByCode.set(v.code_id, (visitsByCode.get(v.code_id) ?? 0) + 1);

  // Pod Leaders (and former leaders) always; members once their link has
  // had a visit or a sign-up in the period, so 1,000+ unused links don't
  // bury the table.
  const signedUpBy = new Set(
    inPeriod
      .filter((r) => r.status !== "void")
      .map((r) => r.referrer_member_id),
  );
  const shown = allCodes.filter(
    (c) =>
      leaderSet.has(c.member_id) ||
      c.code.startsWith("PL-") ||
      visitsByCode.has(c.id) ||
      signedUpBy.has(c.member_id),
  );
  const memberCodes = allCodes.filter(
    (c) => !leaderSet.has(c.member_id) && !c.code.startsWith("PL-"),
  );

  // Members shown only for their link visits aren't named yet.
  const unnamed = shown.map((c) => c.member_id).filter((id) => !names.has(id));
  if (unnamed.length)
    for (const [id, n] of await namesFor(unnamed)) names.set(id, n);

  const leaders: AdminLeaderRow[] = shown
    .map((c) => {
      const mine = inPeriod.filter(
        (r) => r.referrer_member_id === c.member_id && r.status !== "void",
      );
      const f = tally(mine, stages);
      return {
        memberId: c.member_id,
        name: names.get(c.member_id) ?? "ETEN member",
        isLeader: leaderSet.has(c.member_id),
        codeId: c.id,
        code: c.code,
        codeStatus: c.status,
        codeStatusReason: c.status_reason,
        visits: visitsByCode.get(c.id) ?? 0,
        signedUp: f.registered,
        activeReferrals: f.activeReferrals,
        underReview: f.underReview,
      };
    })
    .sort(
      (a, b) =>
        b.activeReferrals - a.activeReferrals ||
        b.signedUp - a.signedUp ||
        a.name.localeCompare(b.name),
    );

  const totals = {
    ...tally(
      inPeriod.filter((r) => r.status !== "void"),
      stages,
    ),
    visits: visits.length,
  };

  return {
    totals,
    leaders,
    memberLinks: {
      total: memberCodes.length,
      used: leaders.filter((l) => !l.isLeader && !l.code.startsWith("PL-"))
        .length,
    },
    records,
    review,
    attention,
    leaderOptions: codeRows
      .filter((c) => activeLeaders.has(c.member_id))
      .map((c) => ({
        id: c.member_id,
        name: names.get(c.member_id) ?? "Pod Leader",
        code: c.code,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}
