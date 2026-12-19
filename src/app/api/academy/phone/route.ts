import { getSupabaseAdmin } from "@/lib/supabase";
import { readAcademyRequest } from "@/lib/eten/academy-signature";
import { checkRateLimit } from "@/lib/eten/spam-guard";
import { normalizePhone } from "@/lib/eten/member-details";
import { saveSignupPhone } from "@/lib/eten/member-details-server";

/**
 * Saves the phone number of a signed-in Academy member who has none on file
 * (they joined before it was required). The member is whoever the ETEN access
 * token belongs to, never an id in the request. Fill-only: a number already on
 * file is kept.
 */
export async function POST(request: Request) {
  const read = await readAcademyRequest(request);
  if (!read.ok) return read.response;
  const { body, ip } = read;

  if (
    !checkRateLimit(`academy-phone:${ip}`, {
      limit: 20,
      windowMs: 15 * 60 * 1000,
    })
  ) {
    return Response.json(
      { error: "Too many attempts.", code: "rate_limited" },
      { status: 429 },
    );
  }

  const phone = normalizePhone(
    typeof body.phone === "string" ? body.phone.slice(0, 40) : "",
  );
  if (!phone) {
    return Response.json(
      { error: "Enter a valid phone number.", code: "invalid_phone" },
      { status: 400 },
    );
  }

  const admin = getSupabaseAdmin();
  const token = typeof body.accessToken === "string" ? body.accessToken : "";
  const { data } = token
    ? await admin.auth.getUser(token)
    : { data: { user: null } };
  if (!data.user) {
    return Response.json({ error: "Please sign in again." }, { status: 401 });
  }

  await saveSignupPhone(data.user.id, phone);
  // saveSignupPhone never throws, so confirm a number is really on file.
  const { data: saved } = await admin
    .from("member_contact")
    .select("phone")
    .eq("member_id", data.user.id)
    .maybeSingle();
  if (!saved?.phone) {
    return Response.json(
      { error: "Couldn't save that. Please try again." },
      { status: 500 },
    );
  }
  return Response.json({ ok: true });
}
