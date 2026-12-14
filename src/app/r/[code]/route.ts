import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { checkRateLimit, clientIp } from "@/lib/eten/spam-guard";
import { REFERRAL_COOKIE, captureReferralVisit } from "@/lib/eten/referrals";

export const runtime = "nodejs";

/**
 * A Pod Leader's referral link: /r/<CODE> (also reached from /join?ref=CODE).
 *
 * Checks the code on the server, records the visit and, for a new visitor,
 * sets an HttpOnly cookie holding only a random token. Then sends them to
 * sign-up (?to=mentorship: the mentorship sign-up), or a signed-in member to
 * their dashboard. Unknown or suspended codes record nothing and still lead
 * to sign-up, with no error, so a stale link never looks broken.
 */
export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ code: string }> },
) {
  const { code } = await ctx.params;
  const url = request.nextUrl;

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const signupPath =
    url.searchParams.get("to") === "mentorship"
      ? "/mentorship/register"
      : "/join";
  const target = new URL(user ? "/dashboard" : signupPath, url.origin);

  // Throttle code guessing: past the limit the link still works, but nothing
  // is checked or recorded.
  const allowed = checkRateLimit(`referral-link:${clientIp(request.headers)}`, {
    limit: 30,
    windowMs: 60_000,
  });
  const result = allowed
    ? await captureReferralVisit({
        rawCode: code,
        existingToken: request.cookies.get(REFERRAL_COOKIE)?.value ?? null,
        signedIn: Boolean(user),
        landingPath: url.pathname,
        campaign: {
          source: url.searchParams.get("utm_source"),
          medium: url.searchParams.get("utm_medium"),
          name: url.searchParams.get("utm_campaign"),
        },
      })
    : ({ kind: "invalid" } as const);

  const res = NextResponse.redirect(target, 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  if (result.kind === "captured") {
    const domain = process.env.NEXT_PUBLIC_COOKIE_DOMAIN;
    res.cookies.set(REFERRAL_COOKIE, result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      expires: result.expiresAt,
      // Shared across the main site and the mentorship address when set.
      ...(domain ? { domain } : {}),
    });
  }
  return res;
}
