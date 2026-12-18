-- ============================================================================
-- ETEN - 82 - ETEN Talent: guided self-assessment (18 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 78 and 81. Idempotent (safe to re-run).
--
-- A member answers eight short statements about one of their skills (two per
-- level of the four-level scale). The answers suggest a level. The result is
-- kept HERE, apart from the member own rating (member_skills.declared_level)
-- and apart from any validated level (PRD SKILL-006). Only if the member
-- chooses "use this as my rating" does Talent set declared_level, through
-- api.set_member_skill from file 81.
--
-- One new table, talent.skill_self_assessments. Each attempt is a new row
-- (history); the newest per skill is the current result. Rows are never
-- updated or deleted by the gateway. Removing a member removes their rows.
-- No ETEN table, view or policy is changed.
--
-- Rollback:
--   drop table if exists talent.skill_self_assessments;
-- ============================================================================

do $$
begin
  if to_regclass('talent.audit_log') is null then
    raise exception 'talent schema not found: run file 78 first';
  end if;
end $$;

create table if not exists talent.skill_self_assessments (
  id               bigint generated always as identity primary key,
  member_id        uuid not null references public.members (id) on delete cascade,
  skill_id         uuid not null references public.skills (id) on delete cascade,
  -- 0 means below Beginner; 1 Beginner to 4 Expert.
  suggested_level  smallint not null check (suggested_level between 0 and 4),
  -- One true or false per statement, in the order of the question set.
  answers          jsonb not null check (jsonb_typeof(answers) = 'array'),
  question_version text not null,
  created_at       timestamptz not null default now()
);

create index if not exists skill_self_assessments_member_skill_idx
  on talent.skill_self_assessments (member_id, skill_id, created_at desc);

alter table talent.skill_self_assessments enable row level security;
revoke all on talent.skill_self_assessments from public, anon, authenticated;
grant select, insert on talent.skill_self_assessments to platform_gateway;

drop policy if exists skill_self_assessments_gateway_read on talent.skill_self_assessments;
create policy skill_self_assessments_gateway_read on talent.skill_self_assessments
  for select to platform_gateway
  using (true);

drop policy if exists skill_self_assessments_gateway_insert on talent.skill_self_assessments;
create policy skill_self_assessments_gateway_insert on talent.skill_self_assessments
  for insert to platform_gateway
  with check (true);

-- ---------------------------------------------------------------------------
-- Check (the SQL editor shows this result)
-- ---------------------------------------------------------------------------
select
  has_table_privilege('platform_gateway', 'talent.skill_self_assessments', 'insert') as gateway_can_record,
  has_table_privilege('platform_gateway', 'talent.skill_self_assessments', 'update') as gateway_can_change,
  (select count(*) from talent.skill_self_assessments) as results_so_far;
