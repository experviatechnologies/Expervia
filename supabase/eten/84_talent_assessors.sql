-- ============================================================================
-- ETEN - 84 - ETEN Talent: assessors (18 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 78. Idempotent (safe to re-run).
--
-- Decision D4: skills are confirmed by evidence and rubric review. Assessors
-- are verified ETEN mentors and operations staff, appointed by operations
-- staff (members.role = operations) in ETEN Talent. An assessor covers
-- chosen Pods, or every Pod when none are chosen. Only an assigned assessor
-- will see a review request (next step).
--
--   api.member_roles   read-only: is the member operations staff, and their
--                      ETEN mentor status (nothing else from those tables)
--   talent.assessors   who is an assessor, for which Pods, appointed by whom
--
-- No ETEN table, view or policy is changed.
--
-- Rollback:
--   drop table if exists talent.assessors;
--   drop view if exists api.member_roles;
-- ============================================================================

do $$
begin
  if to_regclass('talent.audit_log') is null then
    raise exception 'talent schema not found: run file 78 first';
  end if;
  if to_regclass('public.mentor_profiles') is null then
    raise exception 'public.mentor_profiles not found: run file 16 first';
  end if;
end $$;

create or replace view api.member_roles as
select
  m.id                          as member_id,
  (m.role = 'operations')       as is_operations,
  mp.mentor_status::text        as mentor_status
from public.members m
left join public.mentor_profiles mp on mp.member_id = m.id;

revoke all on api.member_roles from public, anon, authenticated;
grant select on api.member_roles to platform_gateway;

create table if not exists talent.assessors (
  member_id    uuid primary key references public.members (id) on delete cascade,
  -- Pods the assessor covers; empty means every Pod.
  pod_ids      uuid[] not null default '{}',
  active       boolean not null default true,
  note         text check (char_length(note) <= 300),
  appointed_by uuid references public.members (id) on delete set null,
  appointed_at timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table talent.assessors enable row level security;
revoke all on talent.assessors from public, anon, authenticated;
grant select, insert, update on talent.assessors to platform_gateway;

drop policy if exists assessors_gateway on talent.assessors;
create policy assessors_gateway on talent.assessors
  for all to platform_gateway using (true) with check (true);

-- ---------------------------------------------------------------------------
-- Check (the SQL editor shows this result)
-- ---------------------------------------------------------------------------
select
  (select count(*) from api.member_roles where is_operations) as operations_staff,
  (select count(*) from api.member_roles where mentor_status is not null and mentor_status <> 'candidate') as verified_mentors,
  has_table_privilege('platform_gateway', 'public.members', 'select') as gateway_reads_members_table;
