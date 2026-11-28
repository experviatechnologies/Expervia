import { getResendClient, escapeHtml } from "@/lib/email";
import {
  saveEventRegistration,
  DuplicateRegistrationError,
} from "@/lib/supabase";
import { HONEYPOT_FIELD } from "@/lib/eten/honeypot";
import { normalizePhone } from "@/lib/eten/member-details";
import {
  isDisposableEmail,
  clientIp,
  checkRateLimit,
} from "@/lib/eten/spam-guard";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type RegistrationPayload = {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  country?: string;
  city?: string;
  jobTitle?: string;
  organization?: string;
  areaOfExpertise?: string;
  membershipStatus?: string;
  heardFrom?: string[];
  learningGoals?: string;
  consent?: boolean;
};

export async function POST(request: Request) {
  let body: Partial<RegistrationPayload> & Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  // Honeypot: real users never see or fill this field. A filled one is a bot —
  // pretend it worked (200) so it doesn't learn to adapt, but store nothing.
  const honeypot = body[HONEYPOT_FIELD];
  if (typeof honeypot === "string" && honeypot.trim() !== "") {
    return Response.json({ ok: true });
  }

  // Best-effort per-IP throttle to blunt rapid floods.
  const ip = clientIp(request.headers);
  if (
    !checkRateLimit(`event-register:${ip}`, {
      limit: 5,
      windowMs: 15 * 60 * 1000,
    })
  ) {
    return Response.json(
      { error: "Too many attempts. Please try again in a little while." },
      { status: 429 },
    );
  }

  const {
    firstName,
    lastName,
    email,
    phone,
    country,
    city,
    jobTitle,
    organization,
    areaOfExpertise,
    membershipStatus,
    heardFrom,
    learningGoals,
    consent,
  } = body;

  if (!firstName?.trim() || !lastName?.trim() || !email?.trim()) {
    return Response.json(
      { error: "First name, last name, and email are required." },
      { status: 400 },
    );
  }

  if (!EMAIL_RE.test(email.trim())) {
    return Response.json(
      { error: "Please provide a valid email address." },
      { status: 400 },
    );
  }

  const cleanPhone = normalizePhone(
    typeof phone === "string" ? phone.slice(0, 40) : "",
  );
  if (!cleanPhone) {
    return Response.json(
      { error: "Enter a valid phone number, for example +234 803 123 4567." },
      { status: 400 },
    );
  }

  if (isDisposableEmail(email.trim())) {
    return Response.json(
      { error: "Please register with a permanent email address." },
      { status: 400 },
    );
  }

  const heardFromList = Array.isArray(heardFrom)
    ? heardFrom.filter((h): h is string => typeof h === "string").join(", ")
    : null;

  // Durable record first — Supabase is the source of truth. If this fails we
  // stop and surface an error so the registrant can retry.
  try {
    await saveEventRegistration({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim(),
      phone: cleanPhone,
      country: country?.trim() || null,
      city: city?.trim() || null,
      jobTitle: jobTitle?.trim() || null,
      organization: organization?.trim() || null,
      areaOfExpertise: areaOfExpertise?.trim() || null,
      membershipStatus: membershipStatus?.trim() || null,
      heardFrom: heardFromList,
      learningGoals: learningGoals?.trim() || null,
      consent: Boolean(consent),
    });
  } catch (err) {
    if (err instanceof DuplicateRegistrationError) {
      return Response.json({ error: err.message }, { status: 409 });
    }
    console.error("Event registration persist failed:", err);
    return Response.json(
      { error: "Failed to register. Please try again." },
      { status: 500 },
    );
  }

  const detailRows = [
    ["Phone / WhatsApp", cleanPhone],
    ["Country", country],
    ["City", city],
    ["Job Title", jobTitle],
    ["Organization", organization],
    ["Area of Expertise", areaOfExpertise],
    ["ETEN Membership", membershipStatus],
    ["Heard About Us Via", heardFromList],
  ]
    .filter(([, value]) => value)
    .map(
      ([label, value]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#8a8a8a;">${label}</td><td>${escapeHtml(
          value as string,
        )}</td></tr>`,
    )
    .join("");

  const goalsBlock = learningGoals?.trim()
    ? `<p style="margin-top:16px;"><strong>What they hope to learn</strong></p>
       <p style="white-space:pre-wrap;">${escapeHtml(learningGoals.trim())}</p>`
    : "";

  // The notification email is best-effort: the record is already saved, so a
  // failed email must not fail the request (that would prompt a duplicate).
  try {
    const { error } = await getResendClient().emails.send({
      from: process.env.CONTACT_FROM_EMAIL!,
      to: process.env.CONTACT_TO_EMAIL!,
      replyTo: email.trim(),
      subject: `New ETEN event registration: ${firstName.trim()} ${lastName.trim()}`,
      html: `
        <h2>New ETEN event registration</h2>
        <table cellspacing="0" cellpadding="0">
          <tr><td style="padding:4px 12px 4px 0;color:#8a8a8a;">Name</td><td>${escapeHtml(
            `${firstName.trim()} ${lastName.trim()}`,
          )}</td></tr>
          <tr><td style="padding:4px 12px 4px 0;color:#8a8a8a;">Email</td><td>${escapeHtml(email.trim())}</td></tr>
          ${detailRows}
        </table>
        ${goalsBlock}
      `,
    });

    if (error) {
      console.error(
        "Resend error (notification only):",
        error.name,
        error.message,
      );
    }
  } catch (err) {
    console.error("Event registration email failed (record saved):", err);
  }

  return Response.json({ success: true });
}
