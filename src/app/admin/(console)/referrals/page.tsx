import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentManager } from "@/lib/supabase-server";
import { isOperations } from "@/lib/auth";
import { resolveDateRange } from "@/lib/eten/date-range";
import { REFERRAL_STAGES, referralUrl } from "@/lib/eten/referrals";
import {
  ATTENTION_DAYS,
  getAdminReferrals,
  type AdminReferralRecord,
} from "@/lib/eten/referral-reports";
import { toCsv } from "@/lib/csv";
import { DownloadCsvButton } from "@/components/shared/download-csv-button";
import { DateRangeFilter } from "@/components/shared/date-range-filter";
import {
  ChangeSteward,
  CopyLinkButton,
  ManualCreditForm,
  ReassignReferral,
  ReferralCodeToggle,
  ReferralStatusButtons,
} from "./referral-controls";

type Who = "leaders" | "members" | "all";

export const metadata: Metadata = {
  title: "Referrals",
  robots: { index: false, follow: false },
};

const STAGE_LABEL = Object.fromEntries(
  REFERRAL_STAGES.map((s) => [s.key, s.label]),
) as Record<string, string>;

const FLAG_LABEL: Record<string, string> = {
  repeat_device: "Second account from the same browser",
  possible_duplicate: "Same mailbox as another account",
};

const STATUS_LABEL: Record<AdminReferralRecord["status"], string> = {
  active: "Counted",
  under_review: "Held for review",
  void: "Voided",
};

const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

const csvBtn =
  "border-eten-line text-eten-ink-muted hover:text-eten-ink hover:bg-eten-panel-hi inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-[12.5px] font-semibold transition-colors";

/**
 * Referral management (step 5): figures across all Pod Leaders, the review
 * queue, every referral with corrections, leaders' links, manual credit and
 * CSV exports. Operations only.
 */
export default async function AdminReferralsPage({
  searchParams,
}: {
  searchParams: Promise<{
    range?: string;
    from?: string;
    to?: string;
    who?: string;
  }>;
}) {
  const manager = await getCurrentManager();
  if (!manager) redirect("/admin/login");
  if (!(await isOperations())) redirect("/dashboard");

  const params = await searchParams;
  const range = resolveDateRange(params);
  const who: Who =
    params.who === "members" || params.who === "all" ? params.who : "leaders";
  const data = await getAdminReferrals(range);
  // Pod Leaders (current or former, PL- codes) vs members (ET- codes).
  const isLeaderRow = (l: (typeof data.leaders)[number]) =>
    l.isLeader || l.code.startsWith("PL-");
  const referrers = data.leaders.filter((l) =>
    who === "all" ? true : who === "leaders" ? isLeaderRow(l) : !isLeaderRow(l),
  );
  const rangeParams: Record<string, string> =
    range.key === "custom"
      ? {
          range: "custom",
          ...(range.from ? { from: range.from } : {}),
          ...(range.to ? { to: range.to } : {}),
        }
      : range.key === "all"
        ? {}
        : { range: range.key };
  const whoHref = (w: Who) => {
    const qs = new URLSearchParams(rangeParams);
    if (w !== "leaders") qs.set("who", w);
    const q = qs.toString();
    return q ? `/admin/referrals?${q}` : "/admin/referrals";
  };
  const t = data.totals;
  const base = Math.max(1, t.registered);
  const shown = data.records.slice(0, 200);
  const suffix =
    range.key === "custom" ? `${range.from}_${range.to}` : range.key;

  const leadersCsv = toCsv(
    [
      "Rank",
      "Name",
      "Role",
      "Code",
      "Link",
      "Mentorship link",
      "Link status",
      "Visits",
      "Signed up",
      "Active referrals",
      "Held for review",
    ],
    referrers.map((l, i) => [
      i + 1,
      l.name,
      l.isLeader
        ? "Pod Leader"
        : l.code.startsWith("PL-")
          ? "Former Pod Leader"
          : "Member",
      l.code,
      referralUrl(l.code),
      `${referralUrl(l.code)}?to=mentorship`,
      l.codeStatus === "active" ? "On" : "Paused",
      l.visits,
      l.signedUp,
      l.activeReferrals,
      l.underReview,
    ]),
  );
  const recordsCsv = toCsv(
    [
      "Member",
      "Email",
      "Referred by",
      "How",
      "Looked after by",
      "Signed up",
      "Stage",
      "Status",
      "Needs attention",
      "Check-ins",
      "Last check-in",
      "Flags",
    ],
    data.records.map((r) => [
      r.referredName,
      r.referredEmail,
      r.referrerName,
      r.method === "manual" ? "Credited by staff" : "Referral link",
      r.stewardName ?? "",
      date(r.signedUpAt),
      STAGE_LABEL[r.stage],
      STATUS_LABEL[r.status],
      r.attention ?? "",
      r.checkIns,
      r.lastCheckInAt ? date(r.lastCheckInAt) : "",
      r.flags.map((f) => FLAG_LABEL[f] ?? f).join("; "),
    ]),
  );

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-7 md:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-[640px]">
          <h1 className="text-eten-ink text-[30px] font-extrabold tracking-[-0.02em]">
            Referrals
          </h1>
          <p className="text-eten-ink-muted mt-1.5 text-[15px]">
            Every member&apos;s referral link: who they bring in and how far
            those people get. People are counted in the period they signed up.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2.5">
          <DateRangeFilter
            active={range.key}
            from={range.from}
            to={range.to}
            label="Referrals date range"
            keep={who === "leaders" ? undefined : { who }}
          />
          <div className="flex flex-wrap gap-2">
            <DownloadCsvButton
              csv={leadersCsv}
              filename={`eten-referrers-${who}-${suffix}.csv`}
              label={
                who === "leaders"
                  ? "Leaders CSV"
                  : who === "members"
                    ? "Members CSV"
                    : "Referrers CSV"
              }
              className={csvBtn}
            />
            <DownloadCsvButton
              csv={recordsCsv}
              filename={`eten-referrals-${suffix}.csv`}
              label="Referrals CSV"
              className={csvBtn}
            />
          </div>
        </div>
      </header>

      {/* Totals */}
      <div className="mb-6 grid [grid-template-columns:repeat(auto-fit,minmax(180px,1fr))] gap-4">
        <Tile label="Link visits" value={t.visits}>
          New visitors who opened a link
        </Tile>
        <Tile label="Signed up" value={t.registered}>
          {pct(t.registered, t.visits)}% of visits
        </Tile>
        <Tile label="Active referrals" value={t.activeReferrals}>
          Signed in, details done, in a pod
        </Tile>
        <Tile
          label="Held for review"
          value={data.review.length}
          warn={data.review.length > 0}
        >
          {data.review.length > 0 ? "Needs a decision" : "Nothing waiting"}
        </Tile>
        <Tile
          label="Needs attention"
          value={data.attention.length}
          warn={data.attention.length > 0}
        >
          Stuck {ATTENTION_DAYS}+ days, no check-in
        </Tile>
      </div>

      {/* Funnel */}
      <section className="bg-eten-panel border-eten-line mb-6 rounded-[18px] border p-6">
        <h2 className="text-eten-ink text-[17px] font-bold">Referral funnel</h2>
        <p className="text-eten-faint mt-1 mb-4 text-[13px]">
          Of {t.registered} counted sign-ups, how many reached each stage.
        </p>
        <div className="flex flex-col gap-3">
          {REFERRAL_STAGES.filter((s) => s.key !== "registered").map((s) => (
            <div key={s.key} className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[13px]">
                <span className="text-eten-ink-muted font-medium">
                  {s.label}
                </span>
                <b className="text-eten-ink tabular-nums">
                  {t[s.key]}{" "}
                  <span className="text-eten-faint font-medium">
                    ({pct(t[s.key], t.registered)}%)
                  </span>
                </b>
              </div>
              <div className="bg-eten-accent-soft h-2 overflow-hidden rounded-full">
                <span
                  className="bg-eten-accent block h-full rounded-full"
                  style={{ width: `${(t[s.key] / base) * 100}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Needs attention */}
      {data.attention.length > 0 && (
        <Section
          title={`Needs attention (${data.attention.length})`}
          sub={`People stuck at one step for ${ATTENTION_DAYS} days or more with no check-in in that time, people whose steward no longer leads a pod, and people in a pod with no leader. Their steward sees the same list on My referrals.`}
        >
          <Table
            head={["Member", "Looked after by", "Why", "Last check-in", ""]}
          >
            {data.attention.map((r) => (
              <tr
                key={r.id}
                className="border-eten-line-soft border-b align-top"
              >
                <MemberCell r={r} />
                <Td>{r.stewardName ?? "Nobody"}</Td>
                <Td>
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    {r.attention}
                  </span>
                  <span className="text-eten-faint block text-[11.5px]">
                    Now at: {STAGE_LABEL[r.stage]}
                  </span>
                </Td>
                <Td>{r.lastCheckInAt ? date(r.lastCheckInAt) : "Never"}</Td>
                <Td>
                  <ChangeSteward
                    attributionId={r.id}
                    currentStewardId={r.stewardId}
                    leaders={data.leaderOptions}
                  />
                </Td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {/* Review queue */}
      {data.review.length > 0 && (
        <Section
          title={`Held for review (${data.review.length})`}
          sub="These sign-ups don't count until you approve them. Void the ones that look like the same person twice."
        >
          <Table head={["Member", "Pod Leader", "Signed up", "Why held", ""]}>
            {data.review.map((r) => (
              <tr key={r.id} className="border-eten-line-soft border-b">
                <MemberCell r={r} />
                <Td>{r.referrerName}</Td>
                <Td>{date(r.signedUpAt)}</Td>
                <Td>{r.flags.map((f) => FLAG_LABEL[f] ?? f).join("; ")}</Td>
                <Td>
                  <ReferralStatusButtons
                    attributionId={r.id}
                    status={r.status}
                  />
                </Td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      {/* Leaders */}
      <Section
        title="Leaderboard and links"
        sub={
          who === "leaders"
            ? "Pod Leaders, ranked by active referrals, then sign-ups. They see the same ranking on their My referrals page."
            : `Ranked by active referrals, then sign-ups. Members are listed once their link has had a visit or a sign-up in this period: ${data.memberLinks.used} of ${data.memberLinks.total.toLocaleString("en-GB")} member links so far.`
        }
      >
        <nav
          aria-label="Show referrers"
          className="border-eten-line bg-eten-panel mb-4 inline-flex flex-wrap gap-1 rounded-xl border p-1"
        >
          {(
            [
              ["leaders", "Pod Leaders"],
              ["members", "Members"],
              ["all", "Everyone"],
            ] as const
          ).map(([w, label]) => (
            <Link
              key={w}
              href={whoHref(w)}
              scroll={false}
              aria-current={who === w ? "page" : undefined}
              className={`inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-semibold transition-colors ${
                who === w
                  ? "bg-eten-accent text-white"
                  : "text-eten-ink-muted hover:text-eten-ink hover:bg-eten-hover"
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>
        {referrers.length === 0 ? (
          <Empty>
            {who === "leaders"
              ? "No Pod Leaders have a link yet."
              : "No member's link has been used in this period yet."}
          </Empty>
        ) : (
          <Table
            head={[
              "#",
              who === "leaders" ? "Pod Leader" : "Name",
              "Link",
              "Visits",
              "Signed up",
              "Active",
              "Held",
              "",
            ]}
          >
            {referrers.map((l, i) => (
              <tr key={l.codeId} className="border-eten-line-soft border-b">
                <Td>{i + 1}</Td>
                <Td>
                  <Link
                    href={`/admin/members/${l.memberId}`}
                    className="text-eten-ink font-semibold hover:underline"
                  >
                    {l.name}
                  </Link>
                  {who !== "leaders" && (
                    <span className="text-eten-faint block text-[11.5px]">
                      {l.isLeader
                        ? "Pod Leader"
                        : isLeaderRow(l)
                          ? "Former Pod Leader"
                          : "Member"}
                    </span>
                  )}
                </Td>
                <Td>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px] break-all">
                      {referralUrl(l.code)}
                    </span>
                    <CopyLinkButton url={referralUrl(l.code)} />
                  </div>
                  {l.codeStatus === "suspended" && (
                    <span className="mt-0.5 block text-[11.5px] text-amber-600 dark:text-amber-400">
                      Paused
                      {l.codeStatusReason ? `: ${l.codeStatusReason}` : ""}
                    </span>
                  )}
                </Td>
                <Td num>{l.visits}</Td>
                <Td num>{l.signedUp}</Td>
                <Td num>
                  <b className="text-eten-ink">{l.activeReferrals}</b>
                </Td>
                <Td num>{l.underReview}</Td>
                <Td>
                  <ReferralCodeToggle codeId={l.codeId} status={l.codeStatus} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      {/* All referrals */}
      <Section
        title={`All referrals (${data.records.length})`}
        sub={
          data.records.length > shown.length
            ? `Newest ${shown.length} shown. Download the CSV for all of them.`
            : "Every referral in this period, newest first."
        }
      >
        {shown.length === 0 ? (
          <Empty>No referrals in this period yet.</Empty>
        ) : (
          <Table
            head={[
              "Member",
              "Referred by / looked after by",
              "Signed up",
              "Stage",
              "Status",
              "",
            ]}
          >
            {shown.map((r) => (
              <tr
                key={r.id}
                className="border-eten-line-soft border-b align-top"
              >
                <MemberCell r={r} />
                <Td>
                  {r.referrerName}
                  {r.method === "manual" && (
                    <span className="text-eten-faint block text-[11.5px]">
                      Credited by staff
                    </span>
                  )}
                  {r.stewardId !== r.referrerId && (
                    <span className="text-eten-faint block text-[11.5px]">
                      {r.stewardName
                        ? `Looked after by ${r.stewardName}`
                        : "No steward yet"}
                    </span>
                  )}
                </Td>
                <Td>{date(r.signedUpAt)}</Td>
                <Td>
                  {STAGE_LABEL[r.stage]}
                  {r.attention && (
                    <span className="block text-[11.5px] font-semibold text-amber-700 dark:text-amber-400">
                      {r.attention}
                    </span>
                  )}
                  <span className="text-eten-faint block text-[11.5px]">
                    {r.checkIns === 0
                      ? "No check-ins"
                      : `${r.checkIns} check-in${r.checkIns === 1 ? "" : "s"}, last ${date(r.lastCheckInAt!)}`}
                  </span>
                </Td>
                <Td>
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-[11.5px] font-semibold " +
                      (r.status === "active"
                        ? "bg-eten-verified-soft text-eten-verified"
                        : r.status === "under_review"
                          ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                          : "bg-eten-panel-hi text-eten-faint")
                    }
                  >
                    {STATUS_LABEL[r.status]}
                  </span>
                  {r.reviewReason && (
                    <span className="text-eten-faint mt-1 block max-w-[220px] text-[11.5px]">
                      {r.reviewReason}
                    </span>
                  )}
                </Td>
                <Td>
                  <div className="flex flex-col gap-1.5">
                    <ReferralStatusButtons
                      attributionId={r.id}
                      status={r.status}
                    />
                    {r.status !== "void" && (
                      <>
                        <ReassignReferral
                          attributionId={r.id}
                          currentReferrerId={r.referrerId}
                          leaders={data.leaderOptions}
                        />
                        <ChangeSteward
                          attributionId={r.id}
                          currentStewardId={r.stewardId}
                          leaders={data.leaderOptions}
                        />
                      </>
                    )}
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Section>

      {/* Manual credit */}
      <Section
        title="Credit a referral by hand"
        sub="For someone a member or Pod Leader brought in whose sign-up the link missed, for example they joined on another phone. Credit anyone with a working link by their email or referral code. Only for people who joined after referral links started."
      >
        <div className="max-w-[640px]">
          <ManualCreditForm leaders={data.leaderOptions} />
        </div>
      </Section>
    </div>
  );
}

function Tile({
  label,
  value,
  warn,
  children,
}: {
  label: string;
  value: number;
  warn?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-eten-panel border-eten-line flex flex-col gap-2 rounded-2xl border p-5">
      <span className="text-eten-ink-muted text-[13px] font-semibold">
        {label}
      </span>
      <span
        className={
          "text-[30px] font-extrabold tracking-[-0.02em] tabular-nums " +
          (warn ? "text-amber-600 dark:text-amber-400" : "text-eten-ink")
        }
      >
        {value}
      </span>
      <span className="text-eten-faint text-[12.5px]">{children}</span>
    </div>
  );
}

function Section({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="bg-eten-panel border-eten-line mb-6 rounded-[18px] border p-6">
      <h2 className="text-eten-ink text-[17px] font-bold">{title}</h2>
      {sub && <p className="text-eten-faint mt-1 mb-4 text-[13px]">{sub}</p>}
      {children}
    </section>
  );
}

function Table({
  head,
  children,
}: {
  head: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr className="text-left">
            {head.map((h, i) => (
              <th
                key={`${h}-${i}`}
                className="text-eten-faint border-eten-line border-b px-3 py-2 font-mono text-[11px] font-bold tracking-[0.06em] uppercase"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Td({ children, num }: { children: React.ReactNode; num?: boolean }) {
  return (
    <td
      className={"text-eten-ink-muted px-3 py-3 " + (num ? "tabular-nums" : "")}
    >
      {children}
    </td>
  );
}

function MemberCell({ r }: { r: AdminReferralRecord }) {
  return (
    <td className="px-3 py-3">
      <Link
        href={`/admin/members/${r.referredId}`}
        className="text-eten-ink font-semibold hover:underline"
      >
        {r.referredName}
      </Link>
      <span className="text-eten-faint block text-[12px]">
        {r.referredEmail}
      </span>
    </td>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-eten-faint py-4 text-sm">{children}</p>;
}
