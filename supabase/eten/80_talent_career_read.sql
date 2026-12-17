-- ============================================================================
-- ETEN - 80 - ETEN Talent: career paths for members (18 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 76, 77, 78 and 79. Idempotent (safe to re-run).
--
-- ETEN Talent shows the career content that ETEN admins edit in
-- /admin/careers (files 76 and 77). This file gives the ETEN Talent gateway
-- (platform_gateway) read-only views of the PUBLISHED content, and one
-- function to save a member's target role. Nothing in ETEN changes: no table
-- is altered, and drafts and archived content never reach the views.
--
--   api.career_domains            published areas
--   api.career_domain_pods        the Pods linked to those areas
--   api.career_roles              published roles in published areas
--   api.career_role_requirements  what those roles need
--   api.career_requirement_skills the active skills that meet a requirement
--   api.career_role_transitions   routes between published roles
--   api.member_target_role(member)            read a member's target role
--   api.set_target_role(member, role or null) save or clear it
--
-- The gateway still has no grant on any career table itself.
--
-- Rollback:
--   drop function if exists api.set_target_role(uuid, uuid);
--   drop function if exists api.member_target_role(uuid);
--   drop view if exists api.career_role_transitions, api.career_requirement_skills,
--     api.career_role_requirements, api.career_roles, api.career_domain_pods,
--     api.career_domains;
-- ============================================================================

do $$
begin
  if to_regclass('public.career_role_requirements') is null then
    raise exception 'career tables not found: run files 76 and 77 first';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'platform_gateway') then
    raise exception 'platform_gateway not found: run file 78 first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Published content only
-- ---------------------------------------------------------------------------
create or replace view api.career_domains as
select d.id, d.slug, d.name, d.summary, d.sort, d.reviewed_at
from public.career_domains d
where d.status = 'published';

create or replace view api.career_domain_pods as
select dp.domain_id, dp.pod_id
from public.career_domain_pods dp
join public.career_domains d on d.id = dp.domain_id and d.status = 'published';

create or replace view api.career_roles as
select r.id, r.domain_id, r.slug, r.title, r.summary, r.seniority,
       r.responsibilities, r.entry_expectations, r.evidence_examples,
       r.version, r.sort, r.reviewed_at
from public.career_roles r
join public.career_domains d on d.id = r.domain_id and d.status = 'published'
where r.status = 'published';

create or replace view api.career_role_requirements as
select q.id, q.role_id, q.label, q.required_level, q.importance, q.sort
from public.career_role_requirements q
join public.career_roles r on r.id = q.role_id and r.status = 'published'
join public.career_domains d on d.id = r.domain_id and d.status = 'published';

create or replace view api.career_requirement_skills as
select rs.requirement_id, rs.skill_id
from public.career_requirement_skills rs
join public.skills s on s.id = rs.skill_id and s.is_active
join public.career_role_requirements q on q.id = rs.requirement_id
join public.career_roles r on r.id = q.role_id and r.status = 'published'
join public.career_domains d on d.id = r.domain_id and d.status = 'published';

create or replace view api.career_role_transitions as
select t.from_role_id, t.to_role_id, t.note
from public.career_role_transitions t
join public.career_roles f on f.id = t.from_role_id and f.status = 'published'
join public.career_roles o on o.id = t.to_role_id and o.status = 'published';

revoke all on
  api.career_domains, api.career_domain_pods, api.career_roles,
  api.career_role_requirements, api.career_requirement_skills,
  api.career_role_transitions
from public, anon, authenticated;

grant select on
  api.career_domains, api.career_domain_pods, api.career_roles,
  api.career_role_requirements, api.career_requirement_skills,
  api.career_role_transitions
to platform_gateway;

-- ---------------------------------------------------------------------------
-- 2. A member's target role (only their own row, by the id the gateway
--    takes from the verified sign-in token)
-- ---------------------------------------------------------------------------
create or replace function api.member_target_role(p_member uuid)
returns table (target_role_id uuid, target_set_at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select p.target_role_id, p.target_set_at
  from public.member_development_profiles p
  where p.member_id = p_member;
$$;

-- Saves (or, with a null role, clears) the target role. Only published roles
-- in published areas can be chosen, and only by an active member.
create or replace function api.set_target_role(p_member uuid, p_role uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if not exists (select 1 from public.members m where m.id = p_member and m.status = 'active') then
    raise exception 'member is not active' using errcode = '42501';
  end if;
  if p_role is not null and not exists (
    select 1
    from public.career_roles r
    join public.career_domains d on d.id = r.domain_id and d.status = 'published'
    where r.id = p_role and r.status = 'published'
  ) then
    raise exception 'role is not available' using errcode = '22023';
  end if;

  insert into public.member_development_profiles (member_id, target_role_id, target_set_at)
  values (p_member, p_role, case when p_role is null then null else now() end)
  on conflict (member_id) do update
    set target_role_id = excluded.target_role_id,
        target_set_at  = excluded.target_set_at;
end $$;

revoke all on function api.member_target_role(uuid) from public, anon, authenticated;
revoke all on function api.set_target_role(uuid, uuid) from public, anon, authenticated;
grant execute on function api.member_target_role(uuid) to platform_gateway;
grant execute on function api.set_target_role(uuid, uuid) to platform_gateway;

-- ---------------------------------------------------------------------------
-- Checks (the SQL editor shows the last result)
-- a) published content the members will see
-- ---------------------------------------------------------------------------
select
  (select count(*) from api.career_domains)            as published_areas,
  (select count(*) from api.career_roles)              as published_roles,
  (select count(*) from public.career_roles where status = 'draft') as draft_roles,
  has_table_privilege('platform_gateway', 'public.career_roles', 'select') as gateway_table_read;
