import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_AGE_MS = 5 * 60 * 1000;

/**
 * Reads a request that only the ETEN Academy website's server may send. It
 * signs each one with ACADEMY_SIGNUP_SECRET (HMAC-SHA256 of
 * "<timestamp>.<body>", the same scheme as ETEN Talent), so the visitor IP it
 * forwards can be trusted for rate limiting. Returns the parsed body, or the
 * response to send back.
 */
export async function readAcademyRequest(
  request: Request,
): Promise<
  | { ok: true; body: Record<string, unknown>; ip: string }
  | { ok: false; response: Response }
> {
  const refuse = (status: number, error: string) =>
    ({ ok: false, response: Response.json({ error }, { status }) }) as const;

  const secret = process.env.ACADEMY_SIGNUP_SECRET;
  if (!secret) return refuse(503, "Sign-up is not available right now.");

  const raw = await request.text();
  const timestamp = request.headers.get("x-academy-timestamp") ?? "";
  const signature = request.headers.get("x-academy-signature") ?? "";
  const expected = Buffer.from(
    createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex"),
  );
  const given = Buffer.from(signature);
  const valid =
    /^\d{10}$/.test(timestamp) &&
    Math.abs(Date.now() - Number(timestamp) * 1000) <= MAX_AGE_MS &&
    given.length === expected.length &&
    timingSafeEqual(given, expected);
  if (!valid) return refuse(401, "Not allowed.");

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return refuse(400, "Invalid request body.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    return refuse(400, "Invalid request body.");

  const fields = body as Record<string, unknown>;
  const ip =
    typeof fields.clientIp === "string" && fields.clientIp
      ? fields.clientIp.slice(0, 64)
      : "unknown";
  return { ok: true, body: fields, ip };
}
