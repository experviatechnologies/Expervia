#!/usr/bin/env node
/**
 * Backfill member details from a management-supplied match file (Dec 2026).
 *
 * Input: a JSON array of records with Name, Email, Phone, Location and
 * "Match status" (exported from ETEN_completed_matched_with_audit.xlsx).
 *
 * Rules:
 *   - Members are found by EXACT email (auth account), never by name.
 *   - Phone and location from the file are only used for "Email match" rows;
 *     "Unique name match" rows could belong to a different person.
 *   - A phone number shared by more than one record is skipped.
 *   - Only EMPTY fields are filled: nothing a member typed is overwritten.
 *   - Members still without a location get the default location given by
 *     management (--default-location, e.g. "Lagos").
 *   - --estimate-years 3-5: members with no years of experience get a whole
 *     number in that range at random. Management's rough estimate (14 Dec
 *     2026), TEMPORARY until real figures are collected; the audit log marks
 *     it "management estimate" so these rows can be found and replaced.
 *   - consent_at is set where empty: management confirmed (14 Dec 2026) that
 *     every member in the file consented to share their details.
 *   - Every member changed gets one audit_log row (field names only, no
 *     personal data in the log).
 *
 * Usage (from the repo root):
 *   node scripts/eten/backfill-member-details.mjs <records.json> \
 *     --default-location "Lagos" [--apply]
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (.env.local).
 */
import { readFileSync, existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const locIdx = args.indexOf("--default-location");
const DEFAULT_LOCATION = locIdx >= 0 ? args[locIdx + 1] : null;
const yrsIdx = args.indexOf("--estimate-years");
const YEARS = yrsIdx >= 0 ? args[yrsIdx + 1]?.match(/^(\d+)-(\d+)$/) : null;
if (yrsIdx >= 0 && !YEARS) {
  console.error("--estimate-years needs a range like 3-5");
  process.exit(1);
}
const [YMIN, YMAX] = YEARS ? [Number(YEARS[1]), Number(YEARS[2])] : [0, 0];
const file = args.find((a) => !a.startsWith("--") && a.endsWith(".json"));
if (!file || !existsSync(file)) {
  console.error(
    'Usage: node scripts/eten/backfill-member-details.mjs <records.json> [--default-location "Lagos"] [--apply]',
  );
  process.exit(1);
}

function loadEnv(f) {
  if (!existsSync(f)) return {};
  return Object.fromEntries(
    readFileSync(f, "utf8")
      .split("\n")
      .filter((l) => /^[A-Z0-9_]+=/.test(l))
      .map((l) => {
        const i = l.indexOf("=");
        return [
          l.slice(0, i),
          l
            .slice(i + 1)
            .trim()
            .replace(/^["']|["']$/g, ""),
        ];
      }),
  );
}
const env = { ...loadEnv(".env.local"), ...process.env };
if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.",
  );
  process.exit(1);
}
const sb = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } },
);

const OPS_ACTOR = "27e0afb3-531d-4594-94ff-b6c6451c9865";
const lower = (s) =>
  String(s ?? "")
    .trim()
    .toLowerCase();
const blank = (s) => !String(s ?? "").trim();

/** Same rules as normalizePhone in src/lib/eten/member-details.ts. */
function normalizePhone(raw) {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/[\s().-]/g, "");
  if (!cleaned) return null;
  let digits;
  if (cleaned.startsWith("+")) digits = cleaned.slice(1);
  else if (cleaned.startsWith("00")) digits = cleaned.slice(2);
  else if (/^0\d{10}$/.test(cleaned)) digits = `234${cleaned.slice(1)}`;
  else digits = cleaned;
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return `+${digits}`;
}

async function selectAll(table, cols) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb
      .from(table)
      .select(cols)
      .order("member_id")
      .range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

const records = JSON.parse(readFileSync(file, "utf8"));

// email -> auth user id (= member id)
const idByEmail = new Map();
for (let page = 1; page <= 50; page++) {
  const { data, error } = await sb.auth.admin.listUsers({
    page,
    perPage: 1000,
  });
  if (error) throw error;
  for (const u of data.users) if (u.email) idByEmail.set(lower(u.email), u.id);
  if (data.users.length < 1000) break;
}
const profiles = new Map(
  (await selectAll("profiles", "member_id, location, years_experience")).map(
    (p) => [p.member_id, p],
  ),
);
const contacts = new Map(
  (await selectAll("member_contact", "member_id, phone, consent_at")).map(
    (c) => [c.member_id, c],
  ),
);

// Phones that appear on more than one record are ambiguous: skip them.
const phoneCount = new Map();
for (const r of records) {
  const p = normalizePhone(r.Phone);
  if (p) phoneCount.set(p, (phoneCount.get(p) ?? 0) + 1);
}

const stats = {
  records: records.length,
  noAccount: 0,
  phoneSet: 0,
  phoneSkippedShared: 0,
  phoneSkippedInvalid: 0,
  phoneSkippedNameMatch: 0,
  locationFromFile: 0,
  locationDefault: 0,
  consentSet: 0,
  yearsEstimated: 0,
  membersChanged: 0,
};
const now = new Date().toISOString();
const seen = new Set();

for (const r of records) {
  const id = idByEmail.get(lower(r.Email));
  if (!id || !profiles.has(id)) {
    stats.noAccount += 1;
    continue;
  }
  if (seen.has(id)) continue;
  seen.add(id);

  const emailMatch = r["Match status"] === "Email match";
  const contact = contacts.get(id);
  const profile = profiles.get(id);
  const contactPatch = {};
  const profilePatch = {};

  if (blank(contact?.phone) && !blank(r.Phone)) {
    const phone = normalizePhone(r.Phone);
    if (!emailMatch) stats.phoneSkippedNameMatch += 1;
    else if (!phone) stats.phoneSkippedInvalid += 1;
    else if (phoneCount.get(phone) > 1) stats.phoneSkippedShared += 1;
    else {
      contactPatch.phone = phone;
      stats.phoneSet += 1;
    }
  }
  if (!contact?.consent_at) {
    contactPatch.consent_at = now;
    stats.consentSet += 1;
  }
  if (blank(profile.location)) {
    if (emailMatch && !blank(r.Location)) {
      profilePatch.location = String(r.Location).trim();
      stats.locationFromFile += 1;
    } else if (DEFAULT_LOCATION) {
      profilePatch.location = DEFAULT_LOCATION;
      stats.locationDefault += 1;
    }
  }

  if (YEARS && profile.years_experience == null) {
    profilePatch.years_experience =
      YMIN + Math.floor(Math.random() * (YMAX - YMIN + 1));
    stats.yearsEstimated += 1;
  }

  const fields = [...Object.keys(contactPatch), ...Object.keys(profilePatch)];
  if (!fields.length) continue;
  stats.membersChanged += 1;
  if (!APPLY) continue;

  if (Object.keys(contactPatch).length) {
    const { error } = contact
      ? await sb.from("member_contact").update(contactPatch).eq("member_id", id)
      : await sb
          .from("member_contact")
          .insert({ member_id: id, ...contactPatch });
    if (error) throw new Error(`member_contact ${id}: ${error.message}`);
  }
  if (Object.keys(profilePatch).length) {
    const { error } = await sb
      .from("profiles")
      .update(profilePatch)
      .eq("member_id", id);
    if (error) throw new Error(`profiles ${id}: ${error.message}`);
  }
  const { error } = await sb.from("audit_log").insert({
    actor_id: OPS_ACTOR,
    action: "member_details_backfilled",
    target_type: "member",
    target_id: id,
    reason:
      "Management-supplied details (Facebook lead and membership lists); consent confirmed by management 14 Dec 2026",
    metadata: {
      fields,
      years_experience_source:
        profilePatch.years_experience != null
          ? "management estimate"
          : undefined,
      location_source: profilePatch.location
        ? profilePatch.location === DEFAULT_LOCATION &&
          !(emailMatch && !blank(r.Location))
          ? "management default"
          : "match file"
        : undefined,
    },
  });
  if (error) throw new Error(`audit_log ${id}: ${error.message}`);
}

console.log(APPLY ? "APPLIED" : "DRY RUN (add --apply to write)");
console.log(stats);
