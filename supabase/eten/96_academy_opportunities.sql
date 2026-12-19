-- ============================================================================
-- 96  Expervia Recruiter: ETEN Academy opportunities (Phase 5 step 1)
-- ----------------------------------------------------------------------------
-- Run AFTER 95. Idempotent (safe to re-run).
--
-- Owner decision (19 Dec 2026): Academy opportunities are kept in Recruiter
-- under ONE Expervia organisation, managed by Expervia staff. They still show
-- in the Academy, and they stay off the public Recruiter jobs page.
--
--   1. talent.organisations.academy_publisher: may this organisation post to
--      the Academy. Off for everyone; at most one organisation can have it.
--      Expervia operations staff switch it on in Recruiter.
--   2. talent.vacancies.audience: public (the jobs page, as before) or academy.
--      Every existing vacancy stays public. New columns hold what the Academy
--      shows: who the work is for, full description, what applicants need,
--      time commitment, pay note, learning area, and the old Academy address.
--   3. A project employment type, for Academy opportunities only.
--   4. talent.applications.links: up to five links an applicant adds.
-- No ETEN table, view or policy is changed. No row is changed.
--
-- Rollback (only while no Academy opportunity exists):
--   drop index if exists talent.vacancies_academy_slug_idx;
--   drop index if exists talent.vacancies_academy_open_idx;
--   drop index if exists talent.organisations_academy_publisher_idx;
--   alter table talent.vacancies drop constraint if exists vacancies_audience_fields_check;
--   alter table talent.vacancies drop constraint if exists vacancies_employment_type_check;
--   alter table talent.vacancies add constraint vacancies_employment_type_check
--     check (employment_type in ('full_time', 'part_time', 'contract', 'internship'));
--   alter table talent.vacancies drop column if exists audience, drop column if exists client_name,
--     drop column if exists description, drop column if exists requirements, drop column if exists commitment,
--     drop column if exists pay_note, drop column if exists academy_area, drop column if exists academy_slug;
--   alter table talent.applications drop column if exists links;
--   alter table talent.organisations drop column if exists academy_publisher;
-- ============================================================================

begin;

-- 1. The one organisation that posts to the Academy
alter table talent.organisations add column if not exists academy_publisher boolean not null default false;
create unique index if not exists organisations_academy_publisher_idx
  on talent.organisations (academy_publisher) where academy_publisher;

-- 2. Where a vacancy shows, and what the Academy shows about it
alter table talent.vacancies add column if not exists audience text not null default 'public';
alter table talent.vacancies add column if not exists client_name text;
alter table talent.vacancies add column if not exists description text;
alter table talent.vacancies add column if not exists requirements text[] not null default '{}';
alter table talent.vacancies add column if not exists commitment text;
alter table talent.vacancies add column if not exists pay_note text;
alter table talent.vacancies add column if not exists academy_area text;
alter table talent.vacancies add column if not exists academy_slug text;

-- 3. Projects, for Academy opportunities only
alter table talent.vacancies drop constraint if exists vacancies_employment_type_check;
alter table talent.vacancies add constraint vacancies_employment_type_check
  check (employment_type in ('full_time', 'part_time', 'contract', 'internship', 'project'));

alter table talent.vacancies drop constraint if exists vacancies_audience_fields_check;
alter table talent.vacancies add constraint vacancies_audience_fields_check check (
  audience in ('public', 'academy')
  and cardinality(requirements) <= 20
  and (client_name is null or char_length(client_name) between 2 and 120)
  and (description is null or char_length(description) <= 8000)
  and (commitment is null or char_length(commitment) <= 120)
  and (pay_note is null or char_length(pay_note) <= 200)
  and (academy_area is null or char_length(academy_area) <= 60)
  and (academy_slug is null or char_length(academy_slug) <= 60)
  and (
    (audience = 'academy' and client_name is not null and description is not null)
    or (audience = 'public' and employment_type <> 'project' and client_name is null and description is null
        and cardinality(requirements) = 0 and commitment is null and pay_note is null
        and academy_area is null and academy_slug is null)
  )
);

-- The address an opportunity had in the Academy, so old links keep working
create unique index if not exists vacancies_academy_slug_idx
  on talent.vacancies (academy_slug) where academy_slug is not null;
create index if not exists vacancies_academy_open_idx
  on talent.vacancies (published_at desc, id desc) where audience = 'academy' and status = 'published';

-- 4. Links an applicant adds
alter table talent.applications add column if not exists links text[] not null default '{}';
alter table talent.applications drop constraint if exists applications_links_check;
alter table talent.applications add constraint applications_links_check check (cardinality(links) <= 5);

commit;

-- Check (the SQL editor shows this result): true, true, and 0 Academy opportunities.
select
  exists (select 1 from information_schema.columns where table_schema = 'talent'
           and table_name = 'organisations' and column_name = 'academy_publisher') as has_publisher,
  exists (select 1 from information_schema.columns where table_schema = 'talent'
           and table_name = 'applications' and column_name = 'links') as has_links,
  (select count(*) from talent.vacancies where audience = 'academy') as academy_opportunities;
