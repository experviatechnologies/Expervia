"use server";

import { cookies } from "next/headers";
import { REFERRAL_COOKIE, pendingInvite } from "@/lib/eten/referrals";

/**
 * For the sign-up pages: the first name of the Pod Leader whose link this
 * browser followed, or null. Reveals nothing else, and only about the
 * caller's own referral cookie.
 */
export async function referralInviteName(): Promise<string | null> {
  const token = (await cookies()).get(REFERRAL_COOKIE)?.value ?? null;
  const invite = await pendingInvite(token);
  return invite?.leaderFirstName ?? null;
}
