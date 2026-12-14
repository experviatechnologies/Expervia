import { getSupabaseAdmin } from "@/lib/supabase";
import { sendConfirmationEmail } from "@/lib/eten/confirmation-email";
import { HONEYPOT_FIELD } from "@/lib/eten/honeypot";
import {
  isDisposableEmail,
  clientIp,
  checkRateLimit,
} from "@/lib/eten/spam-guard";
import { verifyTurnstile } from "@/lib/eten/turnstile";
import { normalizePhone } from "@/lib/eten/member-details";
import { saveSignupPhone } from "@/lib/eten/member-details-server";
import { attributeSignup, referralTokenFrom } from "@/lib/eten/referrals";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Body = {
  fullName?: string;
  email?: string;
  phone?: string;
  password?: string;
  intent?: string;
  capabilityArea?: string;
} & Record<string, unknown>;

/**
 * Creates a mentorship Prospect account. The register form posts here (rather
 * than calling signUp directly) so the anti-spam guards run server-side before
 * an account is created. The confirmation email is sent via Resend, not
 * Supabase's built-in SMTP: we generateLink({ type: "signup" }) to create the
 * account + token, then email the /auth/confirm link ourselves. The auth
 * trigger (migration 23) writes signup_source / intent / capability area onto
 * the members row with validated_at null (Prospect).
 */
export async function POST(request: Request) {
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  // Honeypot: a filled hidden field is a bot. Pretend success, create nothing.
  const honeypot = body[HONEYPOT_FIELD];
  if (typeof honeypot === "string" && honeypot.trim() !== "") {
    return Response.json({ ok: true });
  }

  const ip = clientIp(request.headers);
  if (
    !checkRateLimit(`mnt-register:${ip}`, {
      limit: 5,
      windowMs: 15 * 60 * 1000,
    })
  ) {
    return Response.json(
      { error: "Too many attempts. Please try again in a little while." },
      { status: 429 },
    );
  }

  const fullName = body.fullName?.trim() ?? "";
  const email = body.email?.trim() ?? "";
  const password = body.password ?? "";
  const phone = normalizePhone(
    typeof body.phone === "string" ? body.phone.slice(0, 40) : "",
  );
  const intent = body.intent === "mentor" ? "mentor" : "mentee";
  const capabilityArea = body.capabilityArea?.trim() ?? "";

  if (fullName.length < 2) {
    return Response.json(
      { error: "Please enter your full name." },
      { status: 400 },
    );
  }
  if (!EMAIL_RE.test(email)) {
    return Response.json(
      { error: "Please enter a valid email address." },
      { status: 400 },
    );
  }
  if (isDisposableEmail(email)) {
    return Response.json(
      { error: "Please register with a permanent email address." },
      { status: 400 },
    );
  }
  if (!phone) {
    return Response.json(
      { error: "Enter a valid phone number, for example +234 803 123 4567." },
      { status: 400 },
    );
  }
  if (password.length < 8) {
    return Response.json(
      { error: "Password must be at least 8 characters long." },
      { status: 400 },
    );
  }

  // Bot check (Cloudflare Turnstile). No-op until TURNSTILE_SECRET_KEY is set.
  const turnstileToken =
    typeof body.turnstileToken === "string" ? body.turnstileToken : null;
  if (!(await verifyTurnstile(turnstileToken, ip))) {
    return Response.json(
      {
        error: "Verification failed. Please complete the check and try again.",
      },
      { status: 400 },
    );
  }

  const fromEmail = process.env.CONTACT_FROM_EMAIL;
  if (!fromEmail) {
    return Response.json({ error: "Server not configured." }, { status: 500 });
  }

  const origin = new URL(request.url).origin;
  const next =
    intent === "mentor" ? "/mentorship/mentor" : "/mentorship/dashboard";
  const admin = getSupabaseAdmin();

  // Create the account + a signup confirmation link WITHOUT Supabase sending
  // the email (this project delivers auth emails via Resend, not Supabase's
  // built-in SMTP). The trigger reads the metadata onto the members row.
  const { data: link, error } = await admin.auth.admin.generateLink({
    type: "signup",
    email: email.toLowerCase(),
    password,
    options: {
      data: {
        full_name: fullName,
        signup_source: "mentorship",
        mentorship_intent: intent,
        mentorship_capability_area: capabilityArea,
      },
      redirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });

  if (error || !link?.properties?.hashed_token) {
    const msg = (error?.message ?? "").toLowerCase();
    if (msg.includes("registered") || msg.includes("already")) {
      return Response.json(
        { error: "That email is already registered. Try signing in instead." },
        { status: 409 },
      );
    }
    return Response.json(
      { error: "Couldn't create your account. Please try again." },
      { status: 500 },
    );
  }

  // Prefill the "Your details" step; the members row exists via the trigger.
  if (link.user?.id) await saveSignupPhone(link.user.id, phone);

  // Pod Leader referral (SQL 73): credit the leader whose link brought them,
  // from the server's own record behind the referral cookie. Never blocks
  // sign-up.
  if (link.user?.id) {
    await attributeSignup({
      memberId: link.user.id,
      email: email.toLowerCase(),
      token: referralTokenFrom(request),
    });
  }

  const confirmUrl = `${origin}/auth/confirm?token_hash=${encodeURIComponent(
    link.properties.hashed_token,
  )}&type=signup&next=${encodeURIComponent(next)}`;

  const mailError = await sendConfirmationEmail({
    to: email.toLowerCase(),
    name: fullName,
    url: confirmUrl,
    product: "mentorship",
    intent,
  });
  if (mailError) {
    return Response.json(
      {
        error:
          "Account created, but the email failed to send. Contact support.",
      },
      { status: 500 },
    );
  }

  return Response.json({ ok: true });
}
