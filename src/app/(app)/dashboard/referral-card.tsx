import Link from "next/link";
import { ArrowRight, MessageCircle, UserPlus } from "lucide-react";
import type { ReferralSummary } from "@/lib/eten/referral-reports";
import { CopyRow } from "../referrals/referral-link-card";

/**
 * "Invite people to ETEN" on the dashboard: every member's own referral link
 * (SQL 107), ready to copy or share, with how many people it has brought in.
 * The full list and the mentorship link are on My referrals.
 */
export function ReferralCard({ summary }: { summary: ReferralSummary }) {
  const paused = summary.status === "suspended";
  const message = `Join me on ETEN, the Expervia Technology Experts Network. Create your free account here: ${summary.url}`;

  return (
    <section className="bg-eten-panel border-eten-line flex flex-col gap-5 rounded-[18px] border p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="bg-eten-accent-soft text-eten-accent grid size-11 shrink-0 place-items-center rounded-xl">
            <UserPlus className="size-5" strokeWidth={2} aria-hidden />
          </span>
          <div className="max-w-[560px]">
            <h2 className="text-eten-ink text-[18px] font-bold">
              Invite people to ETEN
            </h2>
            <p className="text-eten-ink-muted mt-1 text-[13px] leading-relaxed">
              This is your personal referral link. Anyone who signs up within 30
              days of opening it is counted as someone you brought in.
            </p>
          </div>
        </div>
        <Link
          href="/referrals"
          className="border-eten-line text-eten-ink hover:bg-eten-hover inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-[13px] font-semibold transition-colors"
        >
          See your referrals
          <ArrowRight className="size-4" strokeWidth={2} aria-hidden />
        </Link>
      </div>

      {paused ? (
        <p className="border-trk-warn/30 bg-trk-warn-soft text-trk-warn rounded-xl border px-4 py-3 text-sm">
          {summary.autoPaused
            ? "Your link is paused for now, so new sign-ups through it aren't counted. It comes back on its own when your account is active again."
            : "Your link is paused, so new sign-ups through it aren't counted. Contact the ETEN team if you think this is a mistake."}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <CopyRow label="Your referral link" url={summary.url} />
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-eten-accent inline-flex h-10 items-center gap-2 self-start rounded-lg px-4 text-[13px] font-bold text-white transition-opacity hover:opacity-90"
          >
            <MessageCircle className="size-4" aria-hidden />
            Share on WhatsApp
          </a>
        </div>
      )}

      <dl className="border-eten-line-soft grid grid-cols-2 gap-4 border-t pt-4 sm:max-w-[420px]">
        <div>
          <dt className="text-eten-faint text-[12px] font-semibold">
            Signed up
          </dt>
          <dd className="text-eten-ink text-[22px] font-extrabold tabular-nums">
            {summary.signedUp}
          </dd>
        </div>
        <div>
          <dt className="text-eten-faint text-[12px] font-semibold">
            Active members
          </dt>
          <dd className="text-eten-ink text-[22px] font-extrabold tabular-nums">
            {summary.activeReferrals}
          </dd>
        </div>
      </dl>
      {summary.underReview > 0 && (
        <p className="text-eten-faint -mt-2 text-[12.5px]">
          {summary.underReview} more {summary.underReview === 1 ? "is" : "are"}{" "}
          being checked by the ETEN team and{" "}
          {summary.underReview === 1 ? "isn't" : "aren't"} counted yet.
        </p>
      )}
    </section>
  );
}
