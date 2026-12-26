import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { HandHeart, Trophy, UserPlus, Users } from "lucide-react";
import { getCurrentMember } from "@/lib/auth";
import { resolveDateRange } from "@/lib/eten/date-range";
import { REFERRAL_STAGES, podLeaderIds } from "@/lib/eten/referrals";
import {
  getLeaderboard,
  getMyReferrals,
  getTopReferrers,
} from "@/lib/eten/referral-reports";
import { ReferralLeaderboard } from "@/components/shared/referral-leaderboard";
import { TopReferrers } from "@/components/shared/top-referrers";
import { DateRangeFilter } from "@/components/shared/date-range-filter";
import { ReferralLinkCard } from "./referral-link-card";
import { CheckInForm } from "./check-in-form";

export const metadata: Metadata = {
  title: "My referrals",
  robots: { index: false, follow: false },
};

const STAGE_LABEL = Object.fromEntries(
  REFERRAL_STAGES.map((s) => [s.key, s.label]),
) as Record<string, string>;

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
}

/**
 * A Pod Leader's referrals (step 4): their link, the people they brought in
 * and how far each has got, and the leaderboard. Only for members with a
 * referral code (current or former Pod Leaders); the data is always the
 * signed-in member's own.
 */
export default async function ReferralsPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string }>;
}) {
  const member = await getCurrentMember();
  if (!member) redirect("/signin");

  const range = resolveDateRange(await searchParams);
  const [mine, board, leaders, top] = await Promise.all([
    getMyReferrals(member.id, range),
    getLeaderboard(range),
    podLeaderIds(),
    getTopReferrers(range, member.id),
  ]);
  // Every member has a link (SQL 107); the leaderboard, rank and
  // stewardship figures are for current Pod Leaders.
  const isLeader = leaders.has(member.id);

  if (!mine.code) {
    return (
      <div className="mx-auto w-full max-w-[920px] px-5 py-8 md:px-8 md:py-9">
        <h1 className="text-eten-ink text-[30px] font-extrabold tracking-[-0.02em]">
          Referrals
        </h1>
        <p className="text-eten-ink-muted mt-3 text-[15px]">
          Your personal referral link appears here once your account is fully
          set up. If it doesn&apos;t show up soon, contact the ETEN team.
        </p>
      </div>
    );
  }

  const f = mine.funnel;
  const needHelp = mine.people.filter((p) => p.attention).length;
  const base = Math.max(1, f.registered);
  const funnelStages = REFERRAL_STAGES.filter((s) => s.key !== "registered");

  return (
    <div className="mx-auto w-full max-w-[1100px] px-5 py-8 md:px-8 md:py-9">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-[620px]">
          <h1 className="text-eten-ink text-[30px] font-extrabold tracking-[-0.02em]">
            My referrals
          </h1>
          <p className="text-eten-ink-muted mt-1.5 text-[15px]">
            The people you bring into ETEN, and how far each has got. Help them
            through each step: active members are what count.
          </p>
        </div>
        <DateRangeFilter
          active={range.key}
          from={range.from}
          to={range.to}
          label="Referrals date range"
        />
      </header>

      <div className="mb-6">
        <ReferralLinkCard
          code={mine.code.code}
          url={mine.code.url}
          mentorshipUrl={mine.code.mentorshipUrl}
          suspended={mine.code.status === "suspended"}
          roleRemoved={mine.code.roleRemoved}
        />
      </div>

      {/* Headline figures */}
      <div className="mb-6 grid [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Stat Icon={UserPlus} label="Signed up" value={f.registered}>
          {range.key === "all" ? "All time" : range.label}
        </Stat>
        <Stat Icon={Users} label="Active referrals" value={f.activeReferrals}>
          Signed in, details done and in a pod
        </Stat>
        {isLeader && (
          <>
            <Stat
              Icon={Trophy}
              label="Your rank"
              value={board.find((r) => r.memberId === member.id)?.rank ?? "-"}
            >
              of {board.length} Pod Leaders
            </Stat>
            <Stat Icon={HandHeart} label="Need your help" value={needHelp}>
              {needHelp > 0
                ? "Stuck a week or more, see below"
                : "Everyone is moving along"}
            </Stat>
          </>
        )}
      </div>

      {/* Funnel */}
      <section className="bg-eten-panel border-eten-line mb-6 rounded-2xl border p-5 sm:p-6">
        <h2 className="text-eten-ink text-[17px] font-bold">
          How far your people have got
        </h2>
        <p className="text-eten-faint mt-1 mb-4 text-[13px]">
          Out of {f.registered} who signed up
          {f.underReview > 0
            ? `. ${f.underReview} more are being checked by the ETEN team and aren't counted yet.`
            : "."}
        </p>
        <div className="flex flex-col gap-3">
          {funnelStages.map((s) => (
            <div key={s.key} className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[13px]">
                <span className="text-eten-ink-muted font-medium">
                  {s.label}
                </span>
                <b className="text-eten-ink tabular-nums">{f[s.key]}</b>
              </div>
              <div className="bg-eten-accent-soft h-2 overflow-hidden rounded-full">
                <span
                  className="bg-eten-accent block h-full rounded-full"
                  style={{ width: `${(f[s.key] / base) * 100}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        {/* People */}
        <section className="bg-eten-panel border-eten-line min-w-0 self-start rounded-2xl border">
          <div className="border-eten-line-soft border-b px-5 py-4">
            <h2 className="text-eten-ink text-[17px] font-bold">
              Your people ({mine.people.length})
            </h2>
            <p className="text-eten-faint mt-1 text-[12.5px]">
              Everyone you brought in or look after, whatever the dates above.
              People who need your help come first.
            </p>
          </div>
          {mine.people.length === 0 ? (
            <p className="text-eten-ink-muted px-5 py-8 text-center text-sm">
              Nobody has signed up through your link yet. Share it to get
              started.
            </p>
          ) : (
            <ul className="divide-eten-line-soft divide-y">
              {mine.people.map((p) => (
                <li
                  key={p.attributionId}
                  className={
                    "flex flex-col gap-2.5 px-5 py-4 " +
                    (p.attention ? "bg-amber-500/[0.06]" : "")
                  }
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-eten-ink truncate text-[14px] font-semibold">
                        {p.name}
                      </p>
                      <p className="text-eten-faint text-[12px]">
                        Signed up {shortDate(p.signedUpAt)}
                        {p.referrerName && ` · Referred by ${p.referrerName}`}
                        {p.stewardName && ` · Looked after by ${p.stewardName}`}
                        {p.waitingForSteward &&
                          " · A Pod Leader will look after them once they're in a pod"}
                      </p>
                    </div>
                    <StageDots reached={p.stages} />
                    <span
                      className={
                        "rounded-full px-2.5 py-1 text-[11.5px] font-semibold " +
                        (p.underReview
                          ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                          : "bg-eten-accent-soft text-eten-accent")
                      }
                    >
                      {p.underReview ? "Being checked" : STAGE_LABEL[p.stage]}
                    </span>
                  </div>

                  {p.attention && (
                    <p className="text-[12.5px] font-semibold text-amber-700 dark:text-amber-400">
                      Needs your help: {p.attention.toLowerCase()} after a week
                      or more. Get in touch, then log it here.
                    </p>
                  )}

                  {p.checkIns.length > 0 && (
                    <ul className="border-eten-line flex flex-col gap-1.5 border-l-2 pl-3">
                      {p.checkIns.map((c, k) => (
                        <li key={k} className="text-[12.5px]">
                          <span className="text-eten-faint">
                            {shortDate(c.at)} ·{" "}
                            {c.kind === "check_in" ? "Got in touch" : "Note"}
                            {" · "}
                            {c.author}
                          </span>
                          <span className="text-eten-ink-muted block whitespace-pre-line">
                            {c.body}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {p.isSteward && !p.underReview && (
                    <CheckInForm
                      attributionId={p.attributionId}
                      name={p.name}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-6 self-start">
          {isLeader && <ReferralLeaderboard rows={board} me={member.id} />}
          <TopReferrers
            data={top}
            me={member.id}
            periodLabel={range.key === "all" ? undefined : range.label}
          />
        </div>
      </div>
    </div>
  );
}

function Stat({
  Icon,
  label,
  value,
  children,
}: {
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  value: number | string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-eten-panel border-eten-line flex flex-col gap-3 rounded-2xl border p-5">
      <div className="flex items-center justify-between">
        <span className="text-eten-ink-muted text-[13px] font-semibold">
          {label}
        </span>
        <span className="bg-eten-accent-soft text-eten-accent grid size-9 place-items-center rounded-[10px]">
          <Icon className="size-[18px]" strokeWidth={1.8} />
        </span>
      </div>
      <div className="text-eten-ink text-[32px] font-extrabold tracking-[-0.02em] tabular-nums">
        {value}
      </div>
      <div className="text-eten-ink-muted text-[13px]">{children}</div>
    </div>
  );
}

/** One dot per stage, filled when reached. */
function StageDots({ reached }: { reached: string[] }) {
  const set = new Set(reached);
  return (
    <span
      className="flex items-center gap-1"
      aria-label={`Reached: ${REFERRAL_STAGES.filter((s) => set.has(s.key))
        .map((s) => s.label)
        .join(", ")}`}
    >
      {REFERRAL_STAGES.map((s) => (
        <span
          key={s.key}
          title={s.label}
          className={
            "size-2 rounded-full " +
            (set.has(s.key) ? "bg-eten-accent" : "bg-eten-line")
          }
        />
      ))}
    </span>
  );
}
