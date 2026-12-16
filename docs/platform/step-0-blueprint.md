# Expervia Connected Platform: Step 0 Blueprint

Status: draft for review, 16 Dec 2026
Scope: the ETEN Talent app (members and employers), the shared API that connects every Expervia app, and how ETEN and ETEN Academy plug into it.

---

## 0. Summary

Expervia's apps should feel like one product, the way Google's apps do. That takes three things, not one giant database:

1. **One account.** Everyone signs in with the same ETEN login (Supabase Auth) in every app.
2. **One owner per kind of data.** Each app is the system of record for its own data. Others ask through the API and never keep a competing copy.
3. **Agreed contracts.** A versioned API (`/v1`) and a fixed list of events. Each app gets only the access it needs, and members control what employers see.

The new pieces run on Cloudflare: a **gateway** (the front door API, a Cloudflare Worker) and the **Talent app**. ETEN stays on Vercel and the Academy stays on Render and Vercel. Supabase stays the single identity provider.

---

## 1. The landscape today

| System                                       | Stack and hosting                                                                                                          | Owns today                                                                                                                                                                     | Notes                                                                                                                                                                                                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ETEN network, Expervia site, mentorship, CRM | Next.js 16 on Vercel, Supabase Postgres and Auth                                                                           | Accounts, members, profiles, Pods, skills, mentorship, payments, CRM, career catalogue (SQL 76, 77)                                                                            | No public API; the app uses server actions. Every sign-up creates a `members` row (trigger in `05_auth_triggers.sql`).                                                                                                                                          |
| ETEN Academy                                 | Django and DRF API on Render (free tier, sleeps after 15 min), own Postgres, Next.js site on Vercel, Cloudflare R2 storage | Catalogue, enrolments, payments, learning, evidence review, capability recognitions (with levels), certificates, opportunities and applications, training-client organisations | Already verifies ETEN Supabase tokens (JWKS). Queues signed `capability.recognised` and `certificate.issued` events for ETEN, but **ETEN has no receiver yet**. Keeps its own copy of the Pods list. `capability_name` is free text, not linked to ETEN skills. |
| Talent app                                   | New                                                                                                                        | Nothing yet                                                                                                                                                                    | Members and employers.                                                                                                                                                                                                                                          |
| DNS                                          | Vercel                                                                                                                     | `experviatechnologies.com`                                                                                                                                                     | Stays on Vercel for now (see §12).                                                                                                                                                                                                                              |

---

## 2. Principles

1. **Connect, don't centralise.** No new "everything" database. The gateway holds no data of its own except caches.
2. **One system of record per concept** (§3). If two apps need it, one owns it and the other reads or writes it through the API.
3. **Least privilege.** No app holds another app's master keys. The Supabase service-role key never leaves ETEN's servers.
4. **Consent before visibility.** Employers see only what a member has opened to them, and every view is logged.
5. **Push, don't poll.** Apps learn about changes through signed events and a queue, not repeated calls.
6. **Ship thin slices.** Build only the API endpoints the next feature needs.
7. **Don't rewrite what works.** ETEN and the Academy keep running as they are. They move to the shared API one feature at a time, only when it pays off.

---

## 3. Who owns what (systems of record)

| Concept                                              | Owner                                                                   | Others                                                          |
| ---------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| Login, sessions, password resets                     | Supabase Auth (ETEN project)                                            | Every app verifies tokens                                       |
| Member account, profile, membership ID, V-level      | ETEN                                                                    | Talent and Academy read via API                                 |
| Pods                                                 | ETEN                                                                    | Academy's copy becomes a cache (later)                          |
| Skills list (taxonomy)                               | ETEN `skills` table                                                     | Academy and Talent reference it by ID (§10)                     |
| Self-declared skill levels                           | ETEN `member_skills`                                                    | Talent reads and writes via API                                 |
| Mentorship, circles, sessions, mentor payments       | ETEN                                                                    | Talent reads summaries                                          |
| Courses, enrolments, learning progress               | Academy                                                                 | Talent reads summaries                                          |
| Evidence review, verified capabilities, certificates | Academy                                                                 | Talent receives them as events                                  |
| Career areas, roles, requirements, routes            | Talent (tables stay in Supabase `public` for now, edited in ETEN admin) | ETEN and Academy may read                                       |
| Development plans, target role                       | Talent                                                                  |                                                                 |
| Talent visibility and consent settings               | Talent                                                                  |                                                                 |
| Employer organisations and recruiter seats           | Talent                                                                  | Linked to CRM companies by ID                                   |
| **Opportunities and applications**                   | **Talent**                                                              | **Academy shows and accepts applications through the API** (§6) |
| Academy training clients (B2B learning)              | Academy                                                                 | Linked to the same CRM company later                            |
| Companies as sales accounts                          | CRM (in ETEN)                                                           |                                                                 |

---

## 4. Identity and accounts

**One login for all.** Every app uses the ETEN Supabase project for sign-in. Apps never see passwords; they verify the short-lived access token (JWT) against Supabase's public signing keys (JWKS), as the Academy already does.

**Everyone already on Expervia is already in Talent.** ETEN members and Academy learners use the same ETEN login, so nobody needs a new account. On launch, Talent reads their existing profile, skills and credentials, and they sign in with their ETEN email and password.

**Launch email:**

- **Members who have signed in before** get "Your ETEN Talent profile is ready. Sign in with your ETEN email and password."
- **Migrated members who never set a password** (bulk-imported accounts that were never claimed) get a secure "set your password" link instead, sent through the existing Resend and `generateLink` flow.
- **Unsubscribes are respected** (SQL 60).

**Everyone is an ETEN member, hiring managers included (owner decision, 16 Dec 2026).** Expervia is building a network, so a recruiter who signs up through Talent becomes an ETEN member like anyone else. The existing sign-up trigger (`05_auth_triggers.sql`) already does this, so no change is needed. What makes someone an employer is a **seat in an employer organisation**, held on top of their membership:

| Role          | Who                            | How they get it                                                                        |
| ------------- | ------------------------------ | -------------------------------------------------------------------------------------- |
| Member        | Everyone with an ETEN login    | Normal ETEN sign-up, from any app                                                      |
| Employer seat | Recruiters and hiring managers | Sign up (or sign in) through Talent's employer flow and join or create an organisation |
| Staff         | Expervia operations            | Existing ETEN staff roles, with Talent admin rights on top                             |

**Things to handle because employers are members:**

- **Tagging:** Talent's employer flow records the sign-up source (`origin` or a profile tag), so the CRM and admin reports can tell hiring members apart.
- **Onboarding:** ETEN's onboarding asks for details (job title, CV) that suit job seekers. Employer sign-ups get a lighter version, without being blocked from the platform.
- **Visibility:** a member with an employer seat still controls their own talent visibility like anyone else.

**Employer organisation verification:**

- Company name and registration number.
- A work email domain that matches the company.
- Manual approval by operations.

Until an organisation is verified, its users can post drafts but cannot search members or see profiles.

**Single sign-on across apps:** while the Talent app lives on a `workers.dev` address (§12), people sign in once per app with the same email and password. After the DNS move, all apps live under `experviatechnologies.com`, and a shared session cookie gives true one-click sign-in.

---

## 5. Visibility and privacy (members and employers)

**Default: visible to verified employers (owner decision, 16 Dec 2026).** This follows the existing ETEN public profile (`profiles.profile_public`, public by default since SQL 72). Members can change it at any time.

| Level                                   | Employers can                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Hidden                                  | See nothing                                                                                            |
| Visible to verified employers (default) | Find them in search. See name, headline, Pod, skills with levels, verified credentials, career target. |
| Open to opportunities                   | All of the above, plus a "looking" flag and preferred roles, location and work mode                    |

**Rules:**

- **Existing opt-outs are respected.** A member who has already hidden their ETEN public profile (`profile_public = false`) starts as Hidden in Talent.
- **Contact details are never shown in search.** An employer sends an invitation; the member accepts it before contact details are shared.
- **Every profile view and search result shown to an employer is logged.** Members can see which organisations viewed them.
- **The launch email tells every member about the default before employers get access.** It includes a one-click link to hide their profile. Employer search opens only after a notice period (recommended 14 days).
- **Visibility changes are recorded:**
  - the visibility level;
  - when it was set;
  - which privacy notice version applied.

  Hiding a profile takes effect at once.

- **The privacy policy is updated** to name employers as recipients before launch.
- **Legal basis:** the Nigeria Data Protection Act 2023 (NDPC), plus GDPR for members in the EU. Showing profiles to employers by default relies on members joining a talent network for career opportunities, plus clear notice and an easy opt-out. A short review by a lawyer is recommended before employer search opens.
- **Existing promises stay.** Public `/experts` profiles keep working as they are. Talent visibility is a separate, opt-in setting (decision D5 carries over).

---

## 6. Opportunities: one record, two storefronts

Each opportunity and each application exists **once**, in Talent. Both apps show them and accept applications.

|               | Talent                                              | Academy                                                                                                                    |
| ------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Who uses it   | Employers post and manage; members browse and apply | Learners browse and apply                                                                                                  |
| What it shows | All open opportunities                              | Learning-linked ones (internships, placements, projects for a track or cohort), filtered by a `source` or `audience` field |
| How           | Directly                                            | Through the gateway API                                                                                                    |

**What has to happen:**

1. **Migrate the Academy's records into Talent, once:**
   - opportunities;
   - applications;
   - the free-text `organisation` names, which become linked employer records where possible.
2. **Point the Academy at the gateway.** Its opportunity pages and its apply action call the gateway instead of the Academy's own tables. The Academy's tables become read-only, then get retired.
3. **Track where each application came from** (`channel = talent | academy`) so reports still show each app's contribution.

**Why Talent owns them:** employers, their pipelines and any future billing live in Talent. The Academy keeps a better learner experience by filtering, not by owning a second copy.

---

## 7. Architecture

```
  talent (Next.js, Cloudflare)   academy site (Vercel)   eten (Vercel)   future apps
           │                            │                     │
           └──────────────► GATEWAY (Cloudflare Worker, Hono) ◄┘
                            /v1/...  verify JWT · scopes · rate limit · audit
                 ┌──────────────┬───────────────┬──────────────────┐
                 ▼              ▼               ▼                  ▼
         talent module    eten module     academy module     events receiver
         (talent schema)  (api.* views)   (Academy API,      (/v1/events/academy)
                 │              │          service token)          │
                 └──── Supabase Postgres via Hyperdrive ────┘   Cloudflare Queue
                       as dedicated role `platform_gateway`          │
                                                            consumers: Talent
                                                            projections, ETEN badges
```

**Key choices:**

- **The gateway is a Cloudflare Worker using the Hono framework.** It's small, fast and has no servers to manage. It is the only public API. The Talent app's own pages call it too.
- **Talent's data lives in the same Supabase Postgres, in its own schema `talent`.** This avoids a third database to run and back up. A single query can then join consent with profiles, which keeps employer search fast and correct. A separate Cloudflare D1 database was rejected because it would split member data across two databases.
- **The gateway connects to Postgres as its own limited role, `platform_gateway`, through Cloudflare Hyperdrive.**
  - **What it can access:**
    - read and write on the `talent` schema;
    - read on a small `api` schema of views over ETEN data (profile basics, skills, Pods);
    - write on `member_skills` levels.
  - **What it can't access:** payments, the CRM, payouts or Auth tables.
  - **Why it matters:** the service-role key never reaches Cloudflare, so a gateway breach can't touch money or sales data.
- **ETEN data is exposed through views, not raw tables.** The `api.*` views are the contract. ETEN can reshape its own tables freely as long as the views stay the same.
- **The Academy is reached server to server.** The gateway calls the Academy API with a service token for things that must be live (rare). Everything else arrives as events and is stored in Talent as a read-only copy (for example `talent.verified_credentials`). Each copy keeps the Academy's credential ID, so anyone can check it against the Academy's own verify page. This keeps Talent fast even while the Academy server is asleep.
- **Caching:** public career catalogue responses are cached at the edge. Per-user data is never cached at the edge.

---

## 8. API conventions

- **Base URL:** `https://<gateway>/v1/...`. Breaking changes go to `/v2`. Additive changes are allowed in `/v1`.
- **Documentation:** an OpenAPI spec is generated from the code and published at `/v1/openapi.json`.
- **Authentication:**
  - users: `Authorization: Bearer <Supabase access token>`;
  - apps calling server to server: signed service tokens, one per app, each with its own scopes.
- **Scopes:**
  - `profile:read`, `skills:read`, `skills:write`, `career:read`, `plan:write`;
  - `opportunities:read`, `opportunities:write`, `applications:write`;
  - `talent:search` (verified employers only);
  - `credentials:ingest` (the Academy only).
- **Errors:** `{ "error": { "code": "not_found", "message": "..." } }`, with the right HTTP status.
- **Lists:** cursor pagination (`?cursor=&limit=`), maximum 100 per page.
- **Writes:** retries are safe. Writes accept an `Idempotency-Key` header.
- **Every write and every employer read is audited:** who did it, which app, what, and when.
- **Rate limits:** per user and per app, with stricter limits on `talent:search`.

**First endpoints, in the order features need them:**

- `GET /v1/me`
- `GET /v1/career/areas`, `/areas/{slug}`, `/roles/{slug}`
- `GET /v1/me/skills` and `PUT /v1/me/skills/{skillId}` (declared level)
- `GET /v1/me/career-gap?role=`
- `PUT /v1/me/target-role`
- `GET` and `PUT /v1/me/talent-visibility`
- `POST /v1/employers` (sign up an organisation)
- `GET` and `POST /v1/opportunities`
- `POST /v1/opportunities/{id}/applications`
- `GET /v1/talent/search`
- `POST /v1/events/academy`

---

## 9. Events

**Envelope:**

```json
{ "event": "capability.recognised", "id": "<unique>", "occurredAt": "...",
  "source": "academy", "data": { "etenAccountId": "...", ... } }
```

**Transport:**

- Every event is signed with HMAC-SHA256 over the body. The Academy already does this (`X-Academy-Signature`).
- Receivers reject bad signatures and anything older than 5 minutes.
- Each event is processed once, using its `id`.
- The gateway receiver puts events on a Cloudflare Queue. Consumers retry, and events that keep failing go to a dead-letter queue.

**The first events:**

| Event                              | From    | Consumers                                                                   |
| ---------------------------------- | ------- | --------------------------------------------------------------------------- |
| `capability.recognised` (exists)   | Academy | Talent: verified credential and validated skill level. ETEN: profile badge. |
| `certificate.issued` (exists)      | Academy | Talent, ETEN                                                                |
| `enrolment.completed`              | Academy | Talent: development plan progress                                           |
| `opportunity.application_received` | Talent  | Employer notification; Academy learner timeline                             |
| `member.skills_changed`            | ETEN    | Talent: refresh search index                                                |
| `member.deleted`                   | ETEN    | Everyone: erase or anonymise (needed for data protection compliance)        |

**Pointing the Academy at the gateway costs one setting change:** `ETEN_PROFILE_SYNC_URL` becomes the gateway's `/v1/events/academy`.

---

## 10. The shared skills list

The Talent app only works if an Academy credential can count toward a career requirement. Today it can't: the Academy's `capability_name` is free text and the ETEN `skills` list is separate.

1. **Today:** ETEN `skills` becomes the one list, referenced everywhere by ID.
2. **Bridge without touching the Academy:** a Talent table maps each Academy capability name to a skill ID and level. Operations maintain it in an admin screen, and unmapped capabilities show up in a review queue.
3. **Later:** the Academy stores `skill_id` on each evidence requirement directly, and the map is retired.
4. **Optional:** cross-reference our skills to an open framework, such as Lightcast Open Skills or SFIA for IT levels, so employers and partners recognise them.

---

## 11. Security checklist

- **Secrets:**
  - each secret lives only where it's used (Cloudflare secrets for the gateway, Vercel and Render for the others);
  - the service-role key stays in ETEN only;
  - each app has a separate HMAC secret.
- **Tokens:** verified for signature, issuer, audience and expiry, with 30 seconds of tolerance for clock differences. Keys are cached and refreshed when they rotate.
- **Database:** the `platform_gateway` role has the minimum grants (§7). Row checks are done in the gateway for employer reads, and the consent filter is part of every employer query.
- **Employer search:**
  - verified organisations only;
  - rate limited;
  - results capped;
  - no bulk export;
  - every view logged.
- **Input checks:** every request body is validated against a schema (zod). Uploads go to R2 with signed URLs, never through the API.
- **Cross-site access (CORS):** only the known app origins.
- **Edge protection:**
  - Cloudflare firewall and rate limiting on the gateway;
  - Turnstile on the employer sign-up and contact forms.
- **Audit:** an append-only audit table for every write and every employer read, kept for at least 2 years.
- **Data protection:** consent records, member-visible view history, deletion by event (`member.deleted`), and a data export for members later.

---

## 12. Hosting and domains (DNS stays on Vercel for now)

- **Now:**
  - The gateway and Talent run on Cloudflare's own addresses (`*.workers.dev`). This needs no DNS change and can't break email or the existing sites.
  - The new addresses are added to Supabase Auth's allowed redirect URLs and to the CORS lists.
- **Limits while on `workers.dev`:**
  - no shared sign-in cookie with ETEN, so people sign in once more;
  - it doesn't look as polished to employers.

  Acceptable for building and a pilot.

- **Later (planned step):**
  - Move the domain's DNS to Cloudflare, copying every record first: mail MX, Resend SPF, DKIM and DMARC, Vercel and Render records.
  - Then attach `api.` and `talent.experviatechnologies.com`, and turn on the shared session cookie.
  - Moving ETEN and the Academy to Cloudflare after that is optional and can be decided app by app.

---

## 13. Repository and stack

- **New repository `Eten_Talent`**, matching how `Eten_Academy` is organised, with two deployable parts:
  - `gateway/`: Cloudflare Worker, Hono, TypeScript, zod, `jose` for JWT checks, Postgres through Hyperdrive.
  - `web/`: Next.js on Cloudflare Workers through the OpenNext adapter, Tailwind v4, the same design tokens as ETEN.
- **The gateway may move to its own repo later.** Once more than one app depends on it, it becomes shared platform code.
- **Database migrations:** stay in the Expervia repo (`supabase/eten/78+`), because it's one database and the numbers must not clash.
- **Stack test first:** confirm OpenNext supports our Next.js version on Workers. If it doesn't, build `web/` on the newest version it supports.

---

## 14. Reusing the TI-1 to TI-3 work (built in the ETEN repo, not committed)

| Piece                                                    | What happens                                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| SQL 76, 77 (career tables, draft seed, live)             | Stay. Talent reads them through the gateway.                                                                             |
| `src/lib/eten/career.ts` and its tests (skill-gap logic) | Copied into the gateway unchanged                                                                                        |
| `/admin/careers` editing screens                         | Stay in the ETEN admin console for now                                                                                   |
| `/career` member pages and the sidebar link              | Rebuilt in the Talent app. The ETEN versions are removed before the next ETEN commit, so there is one career experience. |

---

## 15. Roadmap

Phases run one at a time, with a go-ahead between each.

| Phase                           | Delivers                                                                                                                                                                                                                               |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P1 Foundations**              | Stack test (OpenNext). `Eten_Talent` repo scaffold. SQL 78: `talent` schema, `api` views, `platform_gateway` role (no sign-up trigger change). Gateway on `workers.dev` with `/v1/health`, token checks, `/v1/me`, audit, rate limits. |
| **P2 Talent for members**       | Career paths, my skills with levels, skill gap, target role, visibility and consent settings. Talent web app live on `workers.dev`.                                                                                                    |
| **P3 Talent for employers**     | Employer sign-up and organisation verification (ops screen). Opportunity posting. Search over consenting members. Invitations. View logging and member-visible view history.                                                           |
| **P4 One opportunities record** | Migrate Academy opportunities and applications. The Academy reads and applies through the gateway. Channel tracking.                                                                                                                   |
| **P5 Events**                   | Gateway receiver and Queue. Academy credentials become verified skills in Talent and badges in ETEN. `member.deleted` handling.                                                                                                        |
| **P6 Shared skills list**       | Capability-to-skill mapping screen and review queue. Optional Lightcast or SFIA cross-reference.                                                                                                                                       |
| **P7 Growth features**          | Development plans, mentor sharing, analytics, then AI recommendations (owner decision).                                                                                                                                                |
| **P7a Launch**                  | Privacy policy update. Launch email to all members (sign-in or set-password links). Notice period, then employer search opens.                                                                                                         |
| **P8 Domains**                  | DNS move to Cloudflare, custom domains, shared sign-in cookie. Decide whether ETEN and the Academy move.                                                                                                                               |

**Deadline note:** P1 plus the first part of P2 is a realistic target for one focused day. Employer features (P3) carry the legal and trust risk and should not be rushed. The consent screens and view logging must ship together with employer search, never after it.

---

## 16. Risks

| Risk                                             | Mitigation                                                                              |
| ------------------------------------------------ | --------------------------------------------------------------------------------------- |
| The Academy API sleeps (Render free tier)        | Talent relies on pushed events and stored copies. The Academy moves to a paid plan.     |
| Hiring members mixed into member reports         | Sign-up source tag; CRM and reports can filter on it                                    |
| Employers misuse member data                     | Consent, verified organisations only, logging, rate limits, no export                   |
| OpenNext doesn't support our Next.js version     | Stack test first. Pin a supported version.                                              |
| Academy capabilities don't match ETEN skills     | The mapping table and review queue (§10)                                                |
| Two career experiences (ETEN and Talent)         | Remove the ETEN `/career` pages before committing                                       |
| Duplicate company records (CRM, Academy, Talent) | Talent employers and Academy clients link to the CRM company ID                         |
| DNS move breaks email                            | Done later, record by record from a checklist, with the existing records exported first |

---

## 17. Decisions

| #     | Decision                                                                                                                                                                                | Status                              |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| P-D1  | Talent serves members and employers                                                                                                                                                     | Decided by owner                    |
| P-D2  | Talent owns opportunities and applications; the Academy is a second storefront                                                                                                          | Decided by owner, 16 Dec 2026       |
| P-D3  | ETEN stays on Vercel, Academy on Render and Vercel; Academy DB leaves the free tier soon                                                                                                | Decided by owner                    |
| P-D4  | DNS stays on Vercel; build on `workers.dev`; DNS move later                                                                                                                             | Decided by owner                    |
| P-D5  | Supabase Auth is the one identity provider. Hiring managers become ETEN members; employer access is a seat in a verified organisation                                                   | Decided by owner, 16 Dec 2026       |
| P-D6  | Talent data in the same Supabase Postgres, schema `talent`, accessed by the gateway as `platform_gateway` through Hyperdrive                                                            | Recommended                         |
| P-D7  | Gateway on Cloudflare Workers with Hono; Talent web is Next.js via OpenNext                                                                                                             | Recommended, pending the stack test |
| P-D8  | Visible to verified employers by default (existing opt-outs kept, launch notice with one-click hide, 14-day notice before employer search); contact only through an accepted invitation | Decided by owner, 16 Dec 2026       |
| P-D9  | ETEN `skills` is the shared skills list, with an interim capability map                                                                                                                 | Recommended                         |
| P-D10 | New repo `Eten_Talent`; migrations stay in the Expervia repo                                                                                                                            | Decided by owner, 16 Dec 2026       |
