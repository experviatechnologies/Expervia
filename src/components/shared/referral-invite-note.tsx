"use client";

import { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { referralInviteName } from "@/lib/eten/referral-invite-action";

/**
 * "Invited by …" on the sign-up pages, shown only when the visitor came
 * through a Pod Leader's referral link. Also tells them, before they sign
 * up, what that leader will be able to see.
 */
export function ReferralInviteNote({ className = "" }: { className?: string }) {
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    referralInviteName()
      .then((n) => {
        if (live) setName(n);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!name) return null;
  return (
    <div
      className={
        "border-brand-200 bg-lavender text-ink flex items-start gap-3 rounded-xl border px-4 py-3 text-sm " +
        className
      }
    >
      <UserPlus className="text-brand-700 mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        <b className="font-semibold">{name} invited you to ETEN.</b> Once you
        join, {name} can see your name and how far you&apos;ve got with setting
        up your account, so they can help you get started.
      </p>
    </div>
  );
}
