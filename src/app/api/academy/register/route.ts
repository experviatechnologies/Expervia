import { getSupabaseAdmin } from "@/lib/supabase";
import { readAcademyRequest } from "@/lib/eten/academy-signature";
import { sendConfirmationEmail } from "@/lib/eten/confirmation-email";
import { checkRateLimit, isDisposableEmail } from "@/lib/eten/spam-guard";
import { normalizePhone } from "@/lib/eten/member-details";
import { saveSignupPhone } from "@/lib/eten/member-details-server";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Creates an ETEN account for someone joining on ETEN Academy (its own /join
 * page, Eten_Academy repo). Academy used to create accounts straight from the
 * browser, which skipped ETEN's rule that every sign-up gives a phone number
 * (found 18 Dec 2026). The account is a normal ETEN account, plus
 * academy_intent (learn or teach), which Academy reads to pick a dashboard.
 *
 * Only the Academy server may call this (see readAcademyRequest). The
 * confirmation link opens on the Academy, which signs the person in there.
 */
export async function POST(request: Request) {
  const read = await readAcademyRequest(request);
  if (!read.ok) return read.response;
  const { body, ip } = read;

  if (!process.env.CONTACT_FROM_EMAIL) {
    return Response.json(
      { error: "Sign-up is not available right now." },
      { status: 503 },
    );
  }
  if (
    !checkRateLimit(`academy-register:${ip}`, {
      limit: 5,
      windowMs: 15 * 60 * 1000,
    })
  ) {
    return Response.json(
      { error: "Too many attempts.", code: "rate_limited" },
      { status: 429 },
    );
  }

  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const fullName = text(body.fullName).trim().slice(0, 120);
  const email = text(body.email).trim().toLowerCase();
  const password = text(body.password);
  const phone = normalizePhone(text(body.phone).slice(0, 40));
  const intent = body.intent === "teach" ? "teach" : "learn";

  // Keys match the Academy form's field names.
  const fields: Record<string, string> = {};
  if (fullName.length < 2) fields.name = "Enter your full name.";
  if (!EMAIL_RE.test(email))
    fields.email = "Enter an email address like name@example.com.";
  else if (isDisposableEmail(email))
    fields.email = "Use a permanent email address.";
  if (!phone)
    fields.phone = "Enter a valid phone number, for example +234 803 123 4567.";
  if (password.length < 8) fields.password = "Use at least 8 characters.";
  if (Object.keys(fields).length > 0 || !phone) {
    return Response.json(
      { error: "Check the highlighted fields.", fields },
      { status: 400 },
    );
  }

  const site = (
    process.env.ACADEMY_SITE_URL || "https://academy.experviatechnologies.com"
  ).replace(/\/+$/, "");
  const next = encodeURIComponent(
    intent === "teach" ? "/teach/apply" : "/onboarding",
  );
  const { data: link, error } =
    await getSupabaseAdmin().auth.admin.generateLink({
      type: "signup",
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          academy_intent: intent,
          signup_app: "academy",
        },
        redirectTo: `${site}/auth/confirm?next=${next}`,
      },
    });
  if (error || !link?.properties?.hashed_token) {
    const msg = (error?.message ?? "").toLowerCase();
    if (msg.includes("registered") || msg.includes("already")) {
      return Response.json(
        { error: "That email already has an account.", code: "email_exists" },
        { status: 409 },
      );
    }
    if (error?.code === "weak_password") {
      return Response.json(
        { error: "Choose a less common password.", code: "weak_password" },
        { status: 400 },
      );
    }
    console.error("academy register failed", error?.message);
    return Response.json(
      { error: "Couldn't create your account. Please try again." },
      { status: 500 },
    );
  }

  if (link.user?.id) await saveSignupPhone(link.user.id, phone);

  const mailError = await sendConfirmationEmail({
    to: email,
    name: fullName,
    url: `${site}/auth/confirm?token_hash=${encodeURIComponent(
      link.properties.hashed_token,
    )}&type=signup&next=${next}`,
    product: "academy",
  });
  if (mailError) {
    // The account exists, so the Academy shows "check your inbox", where the
    // person can ask for the email again.
    console.error("academy confirmation email failed", mailError);
  }
  return Response.json({ ok: true });
}
