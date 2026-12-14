import { Trophy } from "lucide-react";
import type { LeaderboardRow } from "@/lib/eten/referral-reports";

/**
 * The Pod Leader leaderboard: ranked by active referrals, then sign-ups.
 * Shown to Pod Leaders (with their own row highlighted) and to admins.
 */
export function ReferralLeaderboard({
  rows,
  me,
}: {
  rows: LeaderboardRow[];
  me?: string;
}) {
  return (
    <section className="bg-eten-panel border-eten-line min-w-0 self-start rounded-2xl border">
      <div className="border-eten-line-soft border-b px-5 py-4">
        <h2 className="text-eten-ink flex items-center gap-2 text-[17px] font-bold">
          <Trophy className="text-eten-accent size-5" aria-hidden />
          Leaderboard
        </h2>
        <p className="text-eten-faint mt-1 text-[12.5px]">
          Ranked by active referrals, then sign-ups.
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-eten-ink-muted px-5 py-8 text-center text-sm">
          No Pod Leaders yet.
        </p>
      ) : (
        <ol className="divide-eten-line-soft divide-y">
          {rows.map((r) => (
            <li
              key={r.memberId}
              className={
                "flex items-center gap-3 px-5 py-3 " +
                (r.memberId === me ? "bg-eten-accent-soft/60" : "")
              }
            >
              <span className="text-eten-faint w-6 text-right text-[13px] font-bold tabular-nums">
                {r.rank}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-eten-ink truncate text-[14px] font-semibold">
                  {r.name}
                  {r.memberId === me && (
                    <span className="text-eten-accent"> (you)</span>
                  )}
                </p>
                {r.pods.length > 0 && (
                  <p className="text-eten-faint truncate text-[12px]">
                    {r.pods.join(", ")}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="text-eten-ink text-[14px] font-bold tabular-nums">
                  {r.activeReferrals}
                </p>
                <p className="text-eten-faint text-[11px] tabular-nums">
                  {r.signedUp} signed up
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
