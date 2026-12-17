import { createHmac, timingSafeEqual } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabase";
import { sendConfirmationEmail } from "@/lib/eten/confirmation-email";
import { checkRateLimit, isDisposableEmail } from "@/lib/eten/spam-guard";
import { verifyTurnstile } from "@/lib/eten/turnstile";
import { normalizePhone } from "@/lib/eten/member-details";
import { saveTalentSignupDetails } from "@/lib/eten/member-details-server";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_AGE_MS = 5 * 60 * 1000;

type Body = {
  fullName?: unknown;
  email?: unknown;
  phone?: unknown;
  gender?: unknown;
  password?: unknown;
  consent?: unknown;
  clientIp?: unknown;
  turnstileToken?: unknown;
};

/**
 * Creates an ETEN account for someone signing up on ETEN Talent (its own
 * sign-up page, Eten_Talent repo). One login everywhere: the account is a
 * normal ETEN account (the sign-up trigger creates the member as for /join),
 * plus the phone and gender Talent requires (SQL 79), with consent.
 *
 * Only the ETEN Talent server may call this. It signs each request with
 * TALENT_SIGNUP_SECRET (HMAC-SHA256 of "<timestamp>.<body>"), so ETEN can trust
 * the visitor IP it forwards for rate limiting. Talent never holds the
 * Supabase service-role key; account creation stays here.
 *
 * The confirmation email is sent through Resend like every ETEN auth email.
 * Its link opens on the Talent site (TALENT_SITE_URL/auth/confirm), which
 * verifies it with the public key and signs the member in there.
 */
export async function POST(request: Request) {
  const secret = process.env.TALENT_SIGNUP_SECRET;
  const talentSite = process.env.TALENT_SITE_URL;
  const fromEmail = process.env.CONTACT_FROM_EMAIL;
  if (!secret || !talentSite || !fromEmail) {
    return Response.json(
      { error: "Sign-up is not available right now." },
      { status: 503 },
    );
  }

  // 1. Is this really the ETEN Talent server, and is the request fresh?
  const raw = await request.text();
  const timestamp = request.headers.get("x-talent-timestamp") ?? "";
  const signature = request.headers.get("x-talent-signature") ?? "";
  const age = Math.abs(Date.now() - Number(timestamp) * 1000);
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${raw}`)
    .digest("hex");
  const valid =
    /^\d{10}$/.test(timestamp) &&
    age <= MAX_AGE_MS &&
    signature.length === expected.length &&
    timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  if (!valid) {
    return Response.json({ error: "Not allowed." }, { status: 401 });
  }

  let body: Body;
  try {
    body = JSON.parse(raw) as Body;
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  // 2. The same guards as /api/join/register, keyed on the visitor's address.
  const ip =
    typeof body.clientIp === "string" && body.clientIp
      ? body.clientIp.slice(0, 64)
      : "unknown";
  if (
    !checkRateLimit(`talent-register:${ip}`, {
      limit: 5,
      windowMs: 15 * 60 * 1000,
    })
  ) {
    return Response.json(
      { error: "Too many attempts. Please try again in a little while." },
      { status: 429 },
    );
  }

  const fullName =
    typeof body.fullName === "string" ? body.fullName.trim().slice(0, 120) : "";
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const phone = normalizePhone(
    typeof body.phone === "string" ? body.phone.slice(0, 40) : "",
  );
  const gender =
    body.gender === "female" || body.gender === "male" ? body.gender : null;

  const fields: Record<string, string> = {};
  if (fullName.length < 2) fields.fullName = "Please enter your full name.";
  if (!EMAIL_RE.test(email))
    fields.email = "Please enter a valid email address.";
  else if (isDisposableEmail(email))
    fields.email = "Please register with a permanent email address.";
  if (!phone)
    fields.phone = "Enter a valid phone number, for example +234 803 123 4567.";
  if (!gender) fields.gender = "Choose Male or Female.";
  if (password.length < 8) fields.password = "Use at least 8 characters.";
  if (body.consent !== true) fields.consent = "Tick the box to agree.";
  if (Object.keys(fields).length > 0 || !phone || !gender) {
    return Response.json(
      { error: "Check the highlighted fields.", fields },
      { status: 400 },
    );
  }

  const turnstileToken =
    typeof body.turnstileToken === "string" ? body.turnstileToken : null;
  if (!(await verifyTurnstile(turnstileToken, ip))) {
    return Response.json(
      { error: "Verification failed. Please try again." },
      { status: 400 },
    );
  }

  // 3. Create the account and a confirmation link, without Supabase sending
  //    its own email. The trigger makes the member (signup_source 'eten').
  const next = "/app";
  const admin = getSupabaseAdmin();
  const { data: link, error } = await admin.auth.admin.generateLink({
    type: "signup",
    email,
    password,
    options: {
      data: { full_name: fullName, signup_app: "talent" },
      redirectTo: `${talentSite}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });
  if (error || !link?.properties?.hashed_token) {
    const msg = (error?.message ?? "").toLowerCase();
    if (msg.includes("registered") || msg.includes("already")) {
      return Response.json(
        {
          error:
            "That email already has an ETEN account. Sign in with it instead.",
          code: "email_exists",
        },
        { status: 409 },
      );
    }
    return Response.json(
      { error: "Couldn't create your account. Please try again." },
      { status: 500 },
    );
  }

  if (link.user?.id) await saveTalentSignupDetails(link.user.id, phone, gender);

  const confirmUrl = `${talentSite}/auth/confirm?token_hash=${encodeURIComponent(
    link.properties.hashed_token,
  )}&type=signup&next=${encodeURIComponent(next)}`;
  const mailError = await sendConfirmationEmail({
    to: email,
    name: fullName,
    url: confirmUrl,
    product: "talent",
  });
  if (mailError) {
    return Response.json(
      {
        error:
          "Your account was created, but the confirmation email failed to send. Contact us and we will help.",
      },
      { status: 500 },
    );
  }
  return Response.json({ ok: true });
}
