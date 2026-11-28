#!/usr/bin/env node
/**
 * Import Meta (Facebook / Instagram) lead-ad exports into the CRM.
 *
 * Reads the tab-separated, UTF-16 CSVs Meta Ads Manager exports and adds the
 * people who are NOT already in the CRM. A person counts as already there
 * when a CRM contact has the same email, or the same phone number (compared
 * on the last 10 digits, so 0803..., 234803... and +234803... match). The
 * same person appearing in several files is merged into one contact.
 *
 * Matches the CRM's first import (import-seed.mjs): lifecycle 'lead', status
 * 'new', source 'Facebook lead ad' / 'Instagram lead ad', a campaign tag and
 * one "Lead form" timeline entry. Linked to an existing account by email; a
 * phone that belongs to an account with a different email is flagged for
 * review ('phone_match'). It never creates accounts and never sends email.
 *
 * Usage (from the repo root):
 *   node scripts/crm/import-lead-ads.mjs <file.csv> [more.csv ...]          # dry run
 *   node scripts/crm/import-lead-ads.mjs <file.csv> [more.csv ...] --apply  # write
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (.env.local).
 * Lead files hold personal data: keep them out of git.
 */
import { readFileSync, existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const files = args.filter((a) => a !== "--apply");
if (!files.length || files.some((f) => !existsSync(f))) {
  console.error(
    "Usage: node scripts/crm/import-lead-ads.mjs <file.csv> [...] [--apply]",
  );
  process.exit(1);
}

// ---------------------------------------------------------------- env + client
function loadEnv(file) {
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, "utf8")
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

// ------------------------------------------------------------------- helpers
const lower = (s) => (s ? String(s).trim().toLowerCase() : "");
const PLACEHOLDER =
  /^(nil|none|null|n\/?a|-+|\.+|no|nothing|self[\s-]?employed|student|unemployed)$/i;
const clean = (s) => {
  const v = s == null ? "" : String(s).trim();
  return v && !PLACEHOLDER.test(v) ? v : null;
};
/** Last 10 digits, so 0803..., 234803... and +234803... compare equal. */
const phoneKey = (p) => {
  let d = String(p ?? "").replace(/\D/g, "");
  if (d.startsWith("0") && d.length === 11) d = `234${d.slice(1)}`;
  return d.length >= 10 ? d.slice(-10) : "";
};
/** Meta writes "p:+234..." or "p:0803...". Store E.164 where we can. */
const phoneE164 = (p) => {
  const raw = String(p ?? "")
    .replace(/^p:/i, "")
    .trim();
  const cleaned = raw.replace(/[\s().-]/g, "");
  let digits;
  if (cleaned.startsWith("+")) digits = cleaned.slice(1);
  else if (cleaned.startsWith("00")) digits = cleaned.slice(2);
  else if (/^0\d{10}$/.test(cleaned)) digits = `234${cleaned.slice(1)}`;
  else digits = cleaned;
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : raw || null;
};
const titleCase = (s) =>
  String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/\b\p{L}/gu, (c) => c.toUpperCase());
const splitName = (full) => {
  const parts = String(full ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return { first: parts[0] ?? "", last: parts.slice(1).join(" ") };
};
const gender = (g) => {
  const v = lower(g);
  if (["female", "f", "femi"].includes(v)) return "female";
  if (["male", "m", "make"].includes(v)) return "male";
  return null;
};
const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};
async function must(promise, what) {
  const { data, error } = await promise;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}
async function selectAll(table, columns) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = await must(
      sb
        .from(table)
        .select(columns)
        .range(from, from + 999),
      `read ${table}`,
    );
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

/** Meta's export: UTF-16 (with BOM) and tab-separated; UTF-8 also accepted. */
function readLeadCsv(path) {
  const buf = readFileSync(path);
  const text =
    buf[0] === 0xff && buf[1] === 0xfe
      ? buf.subarray(2).toString("utf16le")
      : buf.toString("utf8").replace(/^\uFEFF/, "");
  const firstLine = text.slice(0, text.search(/\r?\n/));
  const sep = firstLine.includes("\t") ? "\t" : ",";
  const records = parseDelimited(text, sep).filter((r) =>
    r.some((c) => c.trim()),
  );
  const head = records[0].map((h) => h.trim());
  return records
    .slice(1)
    .map((cells) =>
      Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? "").trim()])),
    );
}

/** RFC 4180 style: quoted cells may hold the separator, "" and newlines. */
function parseDelimited(text, sep) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

/** What each campaign means in the CRM. */
function campaignInfo(row) {
  const c = `${row.campaign_name} ${row.form_name}`;
  if (/women in tech/i.test(c))
    return {
      tag: "Women in Tech lead",
      audience: "eten",
      product: "women_in_tech",
      community: "women-in-tech",
    };
  if (/aws/i.test(c))
    return {
      tag: "AWS campaign lead",
      audience: "customer",
      product: "expervia",
    };
  if (/mentorship/i.test(c))
    return { tag: "Mentorship lead", audience: "eten", product: "mentorship" };
  return { tag: "Lead ad", audience: "eten", product: "expervia" };
}

const CONTRIBUTION = {
  technical_contributor: "Technical contributor",
  mentor: "Mentor",
  speaker: "Speaker",
  community_leader: "Community leader",
  ambassador: "Ambassador",
  partnership_contributor: "Partnership contributor",
};

// ---------------------------------------------------------------------- run
async function main() {
  // 1. Read and merge every lead (one person per email, else per phone).
  const people = new Map();
  let rowsRead = 0;
  let unusable = 0;
  for (const file of files) {
    for (const r of readLeadCsv(file)) {
      rowsRead++;
      const email = lower(r.email) || null;
      const phone = phoneE164(r.phone_number);
      const pk = phoneKey(phone);
      if (!email && !pk) {
        unusable++;
        continue;
      }
      const key = email ? `email:${email}` : `phone:${pk}`;
      const info = campaignInfo(r);
      const when = new Date(r.created_time).toISOString();
      const contribution =
        CONTRIBUTION[r["how_would_you_like_to_contribute?_"]] ?? null;
      const lead = {
        leadId: r.id,
        campaign: r.campaign_name,
        form: r.form_name,
        platform: r.platform,
        when,
        product: info.product,
        contribution,
      };
      const p = people.get(key);
      if (p) {
        p.tags.add(info.tag);
        if (info.community) p.communities.add(info.community);
        if (info.audience === "eten") p.audience = "eten";
        p.leads.push(lead);
        if (when < p.firstSeen) p.firstSeen = when;
        p.phone ??= phone;
        p.state ??= clean(r.state) && titleCase(r.state);
        p.gender ??= gender(r.gender);
        p.jobTitle ??= clean(r.job_title);
        p.company ??= clean(r.company_name);
        continue;
      }
      const { first, last } = splitName(r.full_name);
      people.set(key, {
        key,
        email,
        phone,
        pk,
        first,
        last,
        state: clean(r.state) && titleCase(r.state),
        gender: gender(r.gender),
        jobTitle: clean(r.job_title),
        company: clean(r.company_name),
        audience: info.audience,
        tags: new Set([info.tag]),
        communities: new Set(info.community ? [info.community] : []),
        platform: r.platform,
        firstSeen: when,
        leads: [lead],
      });
    }
  }

  // 2. What's already in the CRM and on the platform.
  const crm = await selectAll("crm_contacts", "id, email, phone, member_id");
  const crmEmail = new Set(crm.map((c) => c.email).filter(Boolean));
  const crmPhone = new Set(crm.map((c) => phoneKey(c.phone)).filter(Boolean));
  const crmMember = new Set(crm.map((c) => c.member_id).filter(Boolean));

  const users = [];
  for (let page = 1; ; page++) {
    const { data, error } = await sb.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw new Error(`list users: ${error.message}`);
    users.push(...data.users);
    if (data.users.length < 1000) break;
  }
  const memberIds = new Set(
    (await selectAll("members", "id")).map((m) => m.id),
  );
  const contactPhones = new Map(
    (await selectAll("member_contact", "member_id, phone")).map((c) => [
      c.member_id,
      c.phone,
    ]),
  );
  const memberByEmail = new Map();
  const memberByPhone = new Map();
  for (const u of users) {
    if (!memberIds.has(u.id)) continue;
    if (u.email) memberByEmail.set(lower(u.email), u.id);
    const k = phoneKey(contactPhones.get(u.id) ?? u.phone);
    if (k && !memberByPhone.has(k)) memberByPhone.set(k, u.id);
  }

  // 3. Keep only people not in the CRM yet.
  const dupEmail = [];
  const dupPhone = [];
  const toAdd = [];
  for (const p of people.values()) {
    if (p.email && crmEmail.has(p.email)) dupEmail.push(p);
    else if (p.pk && crmPhone.has(p.pk)) dupPhone.push(p);
    else toAdd.push(p);
  }

  let linked = 0;
  let phoneReview = 0;
  const rows = toAdd.map((p) => {
    let memberId = p.email ? (memberByEmail.get(p.email) ?? null) : null;
    if (memberId && crmMember.has(memberId)) memberId = null; // already linked
    if (memberId) linked++;
    let review = null;
    const eten = { prospect: true, stage: "new" };
    if (!memberId && p.pk && memberByPhone.has(p.pk)) {
      review = "phone_match";
      eten.suggested_member_id = memberByPhone.get(p.pk);
      phoneReview++;
    }
    const contributions = p.leads.map((l) => l.contribution).filter(Boolean);
    if (contributions.length)
      eten.wit_contribution = [...new Set(contributions)];
    return {
      import_key: `leadads:${p.key}`,
      member_id: memberId,
      first_name: p.first,
      last_name: p.last,
      email: p.email,
      phone: p.phone,
      job_title: p.jobTitle,
      _company: p.company,
      audience: p.audience,
      lifecycle: "lead",
      lead_status: "new",
      state: p.state,
      country: p.phone?.startsWith("+234") ? "Nigeria" : null,
      gender: p.gender,
      source: p.platform === "ig" ? "Instagram lead ad" : "Facebook lead ad",
      tags: [...p.tags],
      communities: [...p.communities],
      eten,
      email_opt_in: true,
      review_reason: review,
      first_seen_at: p.firstSeen,
      _leads: p.leads,
    };
  });

  const count = (fn) => rows.filter(fn).length;
  console.log(
    `Mode: ${APPLY ? "APPLY (writing)" : "dry run (nothing written)"}`,
  );
  console.log(`Lead rows read: ${rowsRead} from ${files.length} file(s)`);
  console.log(`  no email and no phone (skipped): ${unusable}`);
  console.log(`Distinct people after merging across files: ${people.size}`);
  console.log(`Already in the CRM (skipped):`);
  console.log(`  same email: ${dupEmail.length}`);
  console.log(`  same phone, different email: ${dupPhone.length}`);
  console.log(`New contacts to add: ${rows.length}`);
  for (const tag of [
    "Mentorship lead",
    "AWS campaign lead",
    "Women in Tech lead",
  ])
    console.log(`  ${tag}: ${count((r) => r.tags.includes(tag))}`);
  console.log(`  linked to an existing account by email: ${linked}`);
  console.log(`  phone matches an account, flagged for review: ${phoneReview}`);
  if (!APPLY) {
    console.log("\nDry run only. Re-run with --apply to write.");
    return;
  }

  // Companies (AWS form asks for one). Insert only names not already there.
  const companies = await selectAll("crm_companies", "id, name");
  const companyId = new Map(companies.map((c) => [lower(c.name), c.id]));
  const newNames = new Map();
  for (const r of rows)
    if (r._company && !companyId.has(lower(r._company)))
      newNames.set(lower(r._company), r._company);
  for (const part of chunk([...newNames.values()], 200)) {
    const made = await must(
      sb
        .from("crm_companies")
        .insert(part.map((name) => ({ name, type: "prospect" })))
        .select("id, name"),
      "insert companies",
    );
    for (const c of made) companyId.set(lower(c.name), c.id);
  }

  const ids = new Map();
  for (const part of chunk(rows, 200)) {
    const made = await must(
      sb
        .from("crm_contacts")
        .insert(
          part.map(({ _company, _leads, ...row }) => ({
            ...row,
            company_id: _company
              ? (companyId.get(lower(_company)) ?? null)
              : null,
          })),
        )
        .select("id, import_key"),
      "insert contacts",
    );
    for (const c of made) ids.set(c.import_key, c.id);
  }

  const activities = rows.flatMap((r) =>
    r._leads.map((l) => ({
      contact_id: ids.get(r.import_key),
      type: "form",
      product: l.product,
      event: "lead_form_submitted",
      subject: `Lead form: ${l.campaign}`,
      body: l.contribution ? `Wants to contribute as: ${l.contribution}` : null,
      payload: {
        lead_id: l.leadId,
        form: l.form,
        platform: l.platform,
        ...(l.contribution ? { contribution: l.contribution } : {}),
      },
      occurred_at: l.when,
      dedupe_key: `leadads:${l.leadId}`,
    })),
  );
  for (const part of chunk(activities, 500)) {
    await must(
      sb
        .from("crm_activities")
        .upsert(part, { onConflict: "dedupe_key", ignoreDuplicates: true }),
      "insert timeline",
    );
  }

  const { count: total } = await sb
    .from("crm_contacts")
    .select("id", { count: "exact", head: true });
  console.log(
    `\nDone. Added ${ids.size} contacts and ${activities.length} timeline entries. CRM now holds ${total} contacts.`,
  );
}

main().catch((e) => {
  console.error(`Import failed: ${e.message}`);
  process.exit(1);
});
