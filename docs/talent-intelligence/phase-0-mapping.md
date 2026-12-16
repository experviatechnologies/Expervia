# ETEN Talent Intelligence & Career Development: Phase 0 Mapping

Version 1.0, 15 December 2026. Source documents: `ETEN_Talent_Intelligence_Career_Development_PRD.docx` (PRD v1.0) and `ETEN_Talent_Intelligence_Claude_Development_Prompt.docx`.

This is the Phase 0 deliverable required by PRD §16 and the master prompt §3. It maps each PRD requirement to the existing ETEN platform, records the working decisions taken, and sets out the build roadmap. No code has been changed for it.

## 1. Existing architecture (summary)

| Area               | What ETEN runs today                                                                                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend / backend | Next.js 16 (App Router, server actions, route handlers), React, Tailwind v4, shadcn components. One codebase for the public site, member app, admin console, CRM, mentorship and tracker. |
| Database           | Supabase Postgres with Row Level Security on every table. 75 numbered migrations in `supabase/eten/`, run manually in the Supabase SQL editor.                                            |
| Identity           | Supabase Auth. One `members` table, roles via `members.role` (member, operations, admin) and `pod_memberships.role_in_pod` (member, co_lead, lead).                                       |
| Email              | Resend, shared branded template, unsubscribe handling.                                                                                                                                    |
| Payments           | Paystack (mentorship sessions, extensions, payouts, refunds).                                                                                                                             |
| Audit              | `audit_log` table written by `src/lib/eten/audit.ts`, viewable at `/admin/audit`.                                                                                                         |
| Tests              | Node test runner over pure library logic (`tests/eten`, `tests/tracker`). No end-to-end suite.                                                                                            |
| Deploy             | Straight to production from `main`; no staging environment, no feature flag service.                                                                                                      |

## 2. Reusable building blocks already in ETEN

| PRD concept                   | Existing ETEN feature                                                                       | Where                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Skills taxonomy               | `skills` table (72 skills across 12 Pods), managed at `/admin/taxonomy`                     | `01_schema.sql`, `29_skills_seed.sql`                                |
| Member skills                 | `member_skills` (member, skill). No level or source yet. Also read by the presales tracker. | `01_schema.sql`, `03_rls.sql`                                        |
| Evidence-validated capability | Capability passport `evidence_records`, staff and mentor review only, no self-add           | `14_capability_passport.sql`, `lib/eten/evidence.ts`                 |
| Readiness ladder              | V-levels V0 to V5 (member-level)                                                            | `13_v_levels.sql`, `lib/eten/v-levels.ts`                            |
| Recognition                   | Expert Score and badges                                                                     | `15_recognition.sql`, `lib/eten/recognition.ts`                      |
| Reviewer workflow             | Circle assignments, evidence submissions, mentor review that writes to the passport         | `18_circle_running.sql`, `(app)/circles`                             |
| Mentorship                    | Verified mentors, Circles, mentee goals, 1:1 bookings, paid sessions                        | migrations 16 to 19, availability and monetization work              |
| Pods                          | Pods, Pod Leaders, rosters, Pod pages, referrals                                            | `(app)/pods`, `73_referrals.sql`                                     |
| Public profile                | `/experts/<handle>`, public by default with opt-out                                         | `72_public_member_profiles.sql`                                      |
| Professional details          | Job title, years of experience, CV, phone, location                                         | `59_member_contact_details.sql`, `lib/eten/member-details.ts`        |
| Certifications                | Certification catalogue and member certifications                                           | `(app)/profile/certifications`, `lib/eten/certifications-catalog.ts` |
| Notifications                 | In-app notifications plus email                                                             | `lib/eten/notifications.ts`                                          |
| Admin console                 | Members, Pods, mentors, taxonomy, reports, audit                                            | `src/app/admin/(console)`                                            |
| CRM                           | Unified CRM with an `academy` product slot reserved                                         | `64_crm_core.sql`                                                    |

## 3. Requirement mapping

Status key: **Built** (already exists), **Extend** (existing feature needs changes), **New** (new module in the ETEN codebase), **External** (depends on a system outside ETEN), **Deferred** (later phase, by decision below).

### 3.1 Personal Development Dashboard

| ID       | Status         | How                                                                                                                 |
| -------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| DASH-001 | New            | New `/career` overview inside the member app, plus a card on the existing `/dashboard`.                             |
| DASH-002 | Extend         | Reuse `profile-completeness.ts`; add a separate "development profile" score. V-level stays the verification signal. |
| DASH-003 | New            | Target role and goals from the new development profile.                                                             |
| DASH-004 | Extend         | Skills from `member_skills` with new level and source labels.                                                       |
| DASH-005 | External       | Academy links only at first; real progress needs an Academy API (see §5).                                           |
| DASH-006 | Built / Extend | Circle memberships and goals exist; surface them on the overview.                                                   |
| DASH-007 | Built          | Pod memberships exist; show them with mapped activities.                                                            |
| DASH-008 | New            | Portfolio (step TI-10).                                                                                             |
| DASH-009 | Extend         | Timeline from `audit_log` and passport events.                                                                      |
| DASH-010 | Built          | Responsive layout system already in place.                                                                          |

### 3.2 Career Path Navigator

| ID                | Status         | How                                                                                                      |
| ----------------- | -------------- | -------------------------------------------------------------------------------------------------------- |
| CAREER-001 to 003 | New            | `career_domains`, `career_roles`, `career_role_requirements` tables; browse pages under `/career/paths`. |
| CAREER-004        | New / External | Academy programmes held as an admin-managed catalogue of deep links until an API exists.                 |
| CAREER-005        | Extend         | Map roles and domains to existing Pods and mentor topics.                                                |
| CAREER-006        | New            | Target role saved on the development profile.                                                            |
| CAREER-007        | New            | Gap view: role competencies against the member's skills, by source.                                      |
| CAREER-008        | New            | `/admin/careers` with draft, published and archived states.                                              |
| CAREER-009        | New            | `role_transitions` table (from role, to role).                                                           |
| CAREER-010        | New            | Owner, version and last-reviewed date on each role.                                                      |

### 3.3 Skills Intelligence and Assessment

| ID             | Status         | How                                                                                            |
| -------------- | -------------- | ---------------------------------------------------------------------------------------------- |
| SKILL-001, 002 | Built / Extend | Add, remove and search exist; add domain grouping.                                             |
| SKILL-003      | Extend         | Add `level` (1 to 4) and `source` to `member_skills`.                                          |
| SKILL-004      | Deferred       | No quiz engine in the first release; validation is by rubric review of evidence (decision D4). |
| SKILL-005      | Extend         | Reuse the Circle review pattern for skill validation requests.                                 |
| SKILL-006      | New            | Self-declared level and validated level stored in separate columns.                            |
| SKILL-007      | Extend         | Link passport evidence and portfolio items to a skill.                                         |
| SKILL-008      | Extend         | History from `audit_log`.                                                                      |
| SKILL-009      | New            | Rubric version stored on each validation.                                                      |
| SKILL-010      | New            | Only the validation action can set the validated level; nothing else writes it.                |

### 3.4 Recommendations

| ID             | Status   | How                                                                                                             |
| -------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| REC-001 to 004 | New      | Rules engine in `lib/eten/career-recommendations.ts` (pure, unit tested); each item carries a "because" reason. |
| REC-005, 006   | New      | `development_actions` with status and target date.                                                              |
| REC-007        | New      | Recommendations are computed on page load, so they always reflect the current state.                            |
| REC-008, 009   | Deferred | Applies only once AI is added (step TI-12).                                                                     |

### 3.5 Portfolio

| ID                   | Status | How                                                                                                                   |
| -------------------- | ------ | --------------------------------------------------------------------------------------------------------------------- |
| PORT-001 to 003, 005 | New    | `portfolio_items` table and pages.                                                                                    |
| PORT-004             | Extend | Reuse the existing upload checks (magic-byte file type checks used for CVs). Malware scanning is not available today. |
| PORT-006, 007        | Extend | Review request goes to the same review queue as skill validation.                                                     |
| PORT-008             | New    | Per-item visibility: private, mentor, public. Default private.                                                        |
| PORT-009             | Extend | Reuse the existing reporting and admin removal patterns.                                                              |

### 3.6 Academy integration

| ID                      | Status   | How                                                                                         |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------- |
| ACADEMY-001, 004 to 006 | External | Need to know whether the Academy has an API or webhooks, and how learners match to members. |
| ACADEMY-002, 003        | New      | Admin-managed programme list with deep links (interim approach allowed by PRD §6.6).        |
| ACADEMY-007, 008        | New      | Show "Open in Academy" only; never show progress ETEN has not received.                     |

### 3.7 Mentorship and Pods

| ID              | Status         | How                                                                                    |
| --------------- | -------------- | -------------------------------------------------------------------------------------- |
| MENTOR-001      | Built / Extend | Mentor discovery and booking exist; link to them from the plan.                        |
| MENTOR-002      | New            | Member shares a development snapshot with their mentors (explicit toggle).             |
| MENTOR-003      | Extend         | Circle goals and feedback exist; link them to development goals.                       |
| MENTOR-004, 005 | Built          | Existing permission and payment rules are reused unchanged.                            |
| POD-001         | New            | Pods recommended through the skill-to-Pod link (every skill already belongs to a Pod). |
| POD-002         | Built          | Pod memberships exist.                                                                 |
| POD-003, 004    | Extend         | Link Pod events to goals; Pod Leaders already manage Pod content.                      |
| POD-005         | New            | Aggregate Pod insights with a minimum group size of 5.                                 |

### 3.8 Admin and analytics

| ID                    | Status | How                                                                               |
| --------------------- | ------ | --------------------------------------------------------------------------------- |
| ADMIN-001 to 006, 008 | New    | New "Talent" report in the existing admin console, reusing the date range filter. |
| ADMIN-007             | Extend | Reuse the existing CSV export (formula escaping, audit logging).                  |
| ADMIN-009             | New    | Part of `/admin/careers`, history via `audit_log`.                                |

## 4. Working decisions

Taken on the owner's instruction to proceed with the engineering recommendations. Any of these can be revisited.

| #   | Decision                                                                                                                                                                                                                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | **First career areas: Cloud Engineering, Cybersecurity, DevOps & Platform Engineering.** They match the most existing Pods (Azure, AWS, GCP; Security, ISC2, ISACA; DevOps, Dev Tools). The other five areas follow once content owners exist.                                      |
| D2  | **Starter content is drafted by engineering and saved as Draft.** Members see nothing until an admin publishes it. Publishing is the subject-matter review gate.                                                                                                                    |
| D3  | **Per-skill levels (1 to 4) are separate from V-levels.** V-levels stay the member-level readiness ladder. Validated skills appear as evidence ops can use when setting a V-level; there is no automatic link. No new score is added to members.                                    |
| D4  | **Validation is by evidence and rubric review, not a quiz engine.** Assessors are verified mentors and operations staff. An approved validation writes a passport evidence record, as Circles already do.                                                                           |
| D5  | **New development data is private by default.** Goals, plan, gaps and portfolio items are private unless the member shares them. The existing public `/experts` profile and its skills list are unchanged. Validated skill badges may show on the public profile.                   |
| D6  | **Academy: deep links only** until an API is confirmed.                                                                                                                                                                                                                             |
| D7  | **AI comes last** (step TI-12) and needs an owner decision on provider and data handling first.                                                                                                                                                                                     |
| D8  | **Release control without new infrastructure.** The Career area stays hidden until its migration has been run (the code checks for the new tables and hides the area if they are missing, as the member-details step already does). Admin-only content stays Draft until published. |
| D9  | **Testing follows current practice:** unit tests for all pure logic (gap calculation, recommendation rules, visibility rules, provenance), plus a type check and production build at each step.                                                                                     |
| D10 | **Navigation:** a new "Career" item in the member app sidebar, with sub-pages Overview, Paths, My Skills, Plan, Portfolio. Mentorship and Pods keep their own existing entries.                                                                                                     |
| D11 | **A role's skill needs are requirements met by any one of several skills** (TI-2). ETEN skills are vendor-specific, so "Cloud networking, level 2" can be met by Azure Networking, AWS VPC or GCP VPC. Replaces the one-skill-per-row table from TI-1 (migration 77).               |

## 5. Open dependencies (owner or management)

1. Named content owners for the three first areas, to review drafts before publishing.
2. Whether Expervia Academy has an API or webhooks, and how its learners match ETEN members.
3. AI provider and data-processing review (before TI-12).
4. Malware scanning for portfolio uploads, or keep portfolio to links and images only (before TI-10).
5. Which analytics Pod Leaders may see (before TI-11).

## 6. Risks

| Risk                                                               | Mitigation                                                                                       |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Changing `member_skills` breaks the presales tracker or onboarding | New columns are additive with defaults; existing reads are untouched.                            |
| Pathways published without expert review                           | Draft by default, publish is an admin action, owner and review date shown.                       |
| Members confuse self-declared and validated skills                 | Separate columns and a consistent provenance label everywhere a skill appears.                   |
| No staging environment                                             | Additive migrations only, each with a rollback block; feature stays hidden until migration runs. |
| Content never gets written                                         | Only three areas at first; drafts provided by engineering.                                       |

## 7. Roadmap

One step at a time. Each step ends with a type check, build and unit tests, and waits for the owner's go-ahead.

| Step                           | Scope                                                                                                                                            | Migration |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| **TI-1 Data foundation**       | Career domains, roles, competencies, transitions; level and source on `member_skills`; development profile; RLS; pure helpers and tests.         | 76        |
| **TI-2 Career content admin**  | `/admin/careers`: create, edit, publish, archive domains and roles; map competencies to skills; draft starter content for the three first areas. | seed 77   |
| **TI-3 Career Paths (member)** | Browse areas and roles, role detail, related and next roles, "Set as my target role". Career nav item.                                           | none      |
| **TI-4 My Skills**             | Self-declared level per skill, source labels, validated badges from passport.                                                                    | none      |
| **TI-5 Gap view and Overview** | Target role against skills; `/career` overview; card on `/dashboard`.                                                                            | none      |
| **TI-6 Development Plan**      | Goals and actions, rules-based recommendations with reasons (Pods, mentors, Circles, Academy links), accept, dismiss, save, done.                | 78        |
| **TI-7 Academy catalogue**     | Admin list of Academy programmes with deep links, mapped to competencies.                                                                        | 79        |
| **TI-8 Mentor sharing**        | Share development snapshot with mentors; link goals to Circles.                                                                                  | 80        |
| **TI-9 Skill validation**      | Request review with evidence, assessor queue, rubric outcome, passport write, audit.                                                             | 81        |
| **TI-10 Portfolio**            | Projects, links, per-item visibility, review requests, public items on `/experts`.                                                               | 82        |
| **TI-11 Talent analytics**     | Admin Talent report, Pod Leader aggregates, export.                                                                                              | none      |
| **TI-12 AI assistance**        | Owner decision gate first. Grounded explanations of gaps and plans, labelled, with feedback.                                                     | tbc       |
