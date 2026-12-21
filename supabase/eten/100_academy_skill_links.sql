-- ============================================================================
-- 100  ETEN Talent: links from the Academy to ETEN skills
-- ----------------------------------------------------------------------------
-- Run AFTER 99. Idempotent (safe to re-run).
--
-- The Academy names capabilities in its own words, on its own scale (V1 to
-- V5). ETEN operations staff decide what each one means on ETEN (blueprint
-- section 10): nothing is guessed.
--
--   1. talent.academy_capability_links: a capability at one Academy level
--      counts as one ETEN skill at one level (1 to 4).
--   2. talent.academy_course_skills: the ETEN skills an Academy course covers,
--      for recommendations. Taking a course never confirms a level.
--   3. talent.skill_validations gets academy_credential_id: a confirmed level
--      that comes from an Academy credential (shown as Evidence-validated).
--      The gateway may delete only those rows, so changing or removing a link
--      updates every member at once. Levels confirmed by ETEN assessors
--      cannot be deleted.
--   4. talent.academy_programmes gets capabilities: what each course can
--      recognise, so staff can link them before anyone earns one.
--   5. talent.plan_actions: a plan step can complete when the Academy says a
--      course is finished.
-- No ETEN table, view or policy changes.
--
-- Rollback:
--   delete from talent.skill_validations where academy_credential_id is not null;
--   drop policy if exists skill_validations_gateway_delete_academy on talent.skill_validations;
--   revoke delete on talent.skill_validations from platform_gateway;
--   drop index if exists talent.skill_validations_academy_idx;
--   alter table talent.skill_validations drop column if exists academy_credential_id;
--   drop table if exists talent.academy_course_skills;
--   drop table if exists talent.academy_capability_links;
--   alter table talent.academy_programmes drop column if exists capabilities;
--   delete from talent.plan_actions where check_kind = 'course';
--   alter table talent.plan_actions drop column if exists check_course;
--   alter table talent.plan_actions drop constraint if exists plan_actions_check_kind_check;
--   alter table talent.plan_actions add constraint plan_actions_check_kind_check
--     check (check_kind in ('rated', 'level', 'confirmed', 'pod'));
-- ============================================================================

begin;

alter table talent.academy_programmes
  add column if not exists capabilities jsonb not null default '[]'::jsonb;

create table if not exists talent.academy_capability_links (
  -- The capability name in lower case with single spaces, as the gateway matches it
  capability    text not null check (char_length(capability) between 1 and 200),
  academy_level smallint not null check (academy_level between 1 and 5),
  skill_id      uuid not null references public.skills (id) on delete cascade,
  level         smallint not null check (level between 1 and 4),
  linked_by     uuid references public.members (id) on delete set null,
  linked_at     timestamptz not null default now(),
  primary key (capability, academy_level)
);

create table if not exists talent.academy_course_skills (
  programme_slug text not null check (char_length(programme_slug) <= 120),
  skill_id       uuid not null references public.skills (id) on delete cascade,
  linked_by      uuid references public.members (id) on delete set null,
  linked_at      timestamptz not null default now(),
  primary key (programme_slug, skill_id)
);
create index if not exists academy_course_skills_skill_idx on talent.academy_course_skills (skill_id);

alter table talent.skill_validations add column if not exists academy_credential_id text;
create unique index if not exists skill_validations_academy_idx
  on talent.skill_validations (academy_credential_id) where academy_credential_id is not null;

alter table talent.plan_actions add column if not exists check_course text;
alter table talent.plan_actions drop constraint if exists plan_actions_check_kind_check;
alter table talent.plan_actions add constraint plan_actions_check_kind_check
  check (check_kind in ('rated', 'level', 'confirmed', 'pod', 'course'));

alter table talent.academy_capability_links enable row level security;
alter table talent.academy_course_skills enable row level security;
revoke all on talent.academy_capability_links, talent.academy_course_skills from public, anon, authenticated;
grant select, insert, update, delete on talent.academy_capability_links, talent.academy_course_skills to platform_gateway;
grant delete on talent.skill_validations to platform_gateway;

drop policy if exists academy_capability_links_gateway on talent.academy_capability_links;
create policy academy_capability_links_gateway on talent.academy_capability_links
  for all to platform_gateway using (true) with check (true);
drop policy if exists academy_course_skills_gateway on talent.academy_course_skills;
create policy academy_course_skills_gateway on talent.academy_course_skills
  for all to platform_gateway using (true) with check (true);
drop policy if exists skill_validations_gateway_delete_academy on talent.skill_validations;
create policy skill_validations_gateway_delete_academy on talent.skill_validations
  for delete to platform_gateway using (academy_credential_id is not null);

commit;

-- Check (the SQL editor shows this result): the first two should be true, the last 0.
select
  to_regclass('talent.academy_capability_links') is not null as has_links,
  exists (select 1 from information_schema.columns
           where table_schema = 'talent' and table_name = 'skill_validations'
             and column_name = 'academy_credential_id') as has_credential_column,
  (select count(*) from talent.skill_validations where academy_credential_id is not null) as academy_levels_so_far;
