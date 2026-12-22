-- ============================================================================
-- 104  ETEN Talent: read-only views for Talent Admin (22 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 103. Idempotent (safe to re-run).
--
-- Talent Admin (ETEN operations staff only, inside ETEN Talent) shows member
-- progress figures and the state of career content. It needs to read, never
-- write, three things that live in ETEN:
--
--   api.member_target_roles   which role each member chose as their target,
--                             for counts only (the gateway already reads one
--                             member at a time through api.member_target_role)
--   api.career_admin_domains  every career area, draft and archived included,
--   api.career_admin_roles    and every role, with status and version
--   api.career_content_history  career content changes from ETEN's audit log
--                             (actions career.*), newest first in the gateway
--
-- Editing career content stays in ETEN's admin console (/admin/careers).
-- No ETEN table, policy or trigger changes. Nothing is written.
--
-- Rollback:
--   drop view if exists api.career_content_history, api.career_admin_roles,
--     api.career_admin_domains, api.member_target_roles;
-- ============================================================================

do $$
begin
  if to_regclass('public.member_development_profiles') is null then
    raise exception 'member_development_profiles not found: run file 80 first';
  end if;
  if to_regclass('public.audit_log') is null then
    raise exception 'audit_log not found';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'platform_gateway') then
    raise exception 'platform_gateway not found: run file 78 first';
  end if;
end $$;

create or replace view api.member_target_roles as
select p.member_id, p.target_role_id, p.target_set_at
from public.member_development_profiles p
where p.target_role_id is not null;

create or replace view api.career_admin_domains as
select d.id, d.slug, d.name, d.status, d.sort, d.owner_id, d.reviewed_at,
       d.published_at, d.created_at, d.updated_at
from public.career_domains d;

create or replace view api.career_admin_roles as
select r.id, r.domain_id, r.slug, r.title, r.status, r.version, r.seniority,
       r.sort, r.owner_id, r.reviewed_at, r.published_at, r.created_at, r.updated_at
from public.career_roles r;

create or replace view api.career_content_history as
select a.id, a.created_at as at, a.actor_id, a.action, a.target_type,
       a.target_id, a.metadata
from public.audit_log a
where a.action like 'career.%';

revoke all on
  api.member_target_roles, api.career_admin_domains, api.career_admin_roles,
  api.career_content_history
from public, anon, authenticated;

grant select on
  api.member_target_roles, api.career_admin_domains, api.career_admin_roles,
  api.career_content_history
to platform_gateway;

-- Check: four true values.
select
  to_regclass('api.member_target_roles') is not null    as has_targets,
  to_regclass('api.career_admin_domains') is not null   as has_domains,
  to_regclass('api.career_admin_roles') is not null     as has_roles,
  to_regclass('api.career_content_history') is not null as has_history;
