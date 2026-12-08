/**
 * Public member profiles (/experts/<handle>, SQL 72). Pure helpers: safe for
 * client and server.
 *
 * Owner decision (30 Nov 2026): profiles are public AUTOMATICALLY, and a
 * member can switch theirs off in Settings. Only active members who have
 * claimed their account are ever shown.
 */

export const PUBLIC_PROFILE_BASE = "/experts";

/** Same rule as the database check (profiles_public_handle_format). */
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{1,47}$/;

/**
 * Tidy what a member typed into a handle: lower-case, spaces and other
 * characters become hyphens. Null when the result still isn't a valid
 * handle (2 to 48 characters, starting with a letter or number).
 */
export function normalizeHandle(raw: string): string | null {
  const v = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "") // fold accents: ọlá -> ola
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  return HANDLE_RE.test(v) ? v : null;
}

export function publicProfilePath(handle: string): string {
  return `${PUBLIC_PROFILE_BASE}/${handle}`;
}
