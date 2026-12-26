import { Medal } from "lucide-react";
import type {
  LeaderboardRow,
  TopReferrers as TopReferrersData,
} from "@/lib/eten/referral-reports";

/**
 * Top referrers across ETEN: members and Pod Leaders together, ranked by
 * active referrals, then sign-ups. Shown to every member on My referrals
 * (their own row highlighted, and shown below the list if outside it).
 */
export function TopReferrers({
  data,
  me,
  periodLabel,
}: {
  data: TopReferrersData;
  me?: string;
  periodLabel?: string;
}) {
  return (
    <section className="bg-eten-panel border-eten-line min-w-0 self-start rounded-2xl border">
      <div className="border-eten-line-soft border-b px-5 py-4">
        <h2 className="text-eten-ink flex items-center gap-2 text-[17px] font-bold">
          <Medal className="text-eten-accent size-5" aria-hidden />
          Top referrers
        </h2>
        <p className="text-eten-faint mt-1 text-[12.5px]">
          Everyone on ETEN who brought people in
          {periodLabel ? ` (${periodLabel})` : ""}. Ranked by active members,
          then sign-ups.
        </p>
      </div>
      {data.rows.length === 0 ? (
        <p className="text-eten-ink-muted px-5 py-8 text-center text-sm">
          Nobody has brought anyone in for this period yet. Share your link and
          be the first.
        </p>
      ) : (
        <ol className="divide-eten-line-soft divide-y">
          {data.rows.map((r) => (
            <Row key={r.memberId} row={r} me={me} />
          ))}
          {data.me && (
            <>
              <li
                aria-hidden
                className="text-eten-faint px-5 py-1 text-center text-[12px]"
              >
                ⋯
              </li>
              <Row row={data.me} me={me} />
            </>
          )}
        </ol>
      )}
    </section>
  );
}

function Row({ row: r, me }: { row: LeaderboardRow; me?: string }) {
  const mine = r.memberId === me;
  return (
    <li
      className={
        "flex items-center gap-3 px-5 py-3 " +
        (mine ? "bg-eten-accent-soft/60" : "")
      }
    >
      <span className="text-eten-faint w-6 text-right text-[13px] font-bold tabular-nums">
        {r.rank}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-eten-ink truncate text-[14px] font-semibold">
          {r.name}
          {mine && <span className="text-eten-accent"> (you)</span>}
        </p>
        {r.isLeader && (
          <p className="text-eten-faint text-[12px]">Pod Leader</p>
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
  );
}
