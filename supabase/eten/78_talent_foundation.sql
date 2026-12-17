-- ============================================================================
-- ETEN - 78 - ETEN Talent: database foundation (17 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 77. Idempotent (safe to re-run). Additive only: no existing ETEN
-- table, column, row, policy or trigger is changed.
--
-- ETEN Talent is a separate app (repo Eten_Talent) that shares this database.
-- Its API (the "gateway", a Cloudflare Worker) connects as its own limited
-- role, platform_gateway, never with the service-role key.
-- See Eten_Talent/docs/BLUEPRINT.md sections 5, 7 and 11.
--
--   schema api       read-only views over ETEN data. The views are the
--                    contract: ETEN may reshape its own tables as long as
--                    these views keep the same columns.
--                      api.member_profiles  profile basics, no contact data
--                      api.pods             Pods
--                      api.pod_memberships  who is in which Pod
--                      api.skills           the shared skills list
--                      api.member_skills    self-declared levels (1 to 4)
--   schema talent    data owned by ETEN Talent
--                      talent.member_visibility          current setting
--                      talent.member_visibility_history  every change
--                      talent.member_visibility_effective  setting for
--                                         every member, with the default
--                      talent.audit_log   append-only audit trail
--   role             platform_gateway: NOLOGIN here. The owner turns on
--                    login with a password in a separate one-off statement
--                    (Phase 1 step 4). The password is never stored in a file.
--
-- What platform_gateway can do after this file:
--   read the api views; read and write talent.member_visibility; read the
--   visibility history and the effective view; add to and read the audit log.
--   Nothing else: no ETEN table directly, no payments, CRM, payouts or auth.
--
-- Visibility (owner decision P-D8): members are visible to VERIFIED employers
-- by default and can hide themselves at any time. A member who has switched
-- off their ETEN public profile (profiles.profile_public = false) starts
-- hidden. Employer search must also require an active, claimed member; that
-- filter lives in the gateway queries (Phase 4). No employer can search
-- until the launch gate in ROADMAP.md is complete.
--
-- Both schemas must NOT be added to the Data API (PostgREST) exposed schemas
-- in Supabase settings. anon and authenticated get no access to either.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. The gateway role (no login yet, no password in this file)
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'platform_gateway') then
    create role platform_gateway nologin noinherit nocreatedb nocreaterole;
  end if;
end $$;

-- Safety limits for every gateway connection.
alter role platform_gateway set statement_timeout = '10s';
alter role platform_gateway set idle_in_transaction_session_timeout = '30s';
alter role platform_gateway set search_path = pg_catalog;
alter role platform_gateway connection limit 40;

-- ---------------------------------------------------------------------------
-- 2. Schemas
-- ---------------------------------------------------------------------------
create schema if not exists api;
create schema if not exists talent;

revoke all on schema api from public, anon, authenticated;
revoke all on schema talent from public, anon, authenticated;

grant usage on schema api to platform_gateway;
grant usage on schema talent to platform_gateway;

-- ---------------------------------------------------------------------------
-- 3. api views over ETEN data (read-only contract)
-- Views run with the rights of their owner, so platform_gateway needs no
-- grant on the ETEN tables underneath. Contact details, CV paths, V-levels
-- and membership IDs are deliberately left out.
-- ---------------------------------------------------------------------------
create or replace view api.member_profiles as
select
  m.id                              as member_id,
  p.full_name,
  p.headline,
  p.photo_url,
  p.location,
  p.job_title,
  p.years_experience,
  p.industry_experience,
  p.bio,
  p.primary_specialization_pod_id   as primary_pod_id,
  p.public_handle,
  p.profile_public,
  (m.status = 'active')             as is_active,
  (m.claimed_at is not null)        as is_claimed,
  (m.validated_at is not null)      as is_validated,
  m.created_at                      as member_since,
  p.updated_at
from public.members m
join public.profiles p on p.member_id = m.id;

create or replace view api.pods as
select id, slug, name, description, is_main
from public.pods;

create or replace view api.pod_memberships as
select pod_id, member_id, role_in_pod::text as role_in_pod, joined_at
from public.pod_memberships;

create or replace view api.skills as
select id, slug, name, pod_id, is_active, sort
from public.skills;

-- Only the self-declared career level (1 Beginner to 4 Expert). The presales
-- column member_skills.level is a different scale and is not exposed.
create or replace view api.member_skills as
select member_id, skill_id, declared_level, created_at, updated_at
from public.member_skills;

revoke all on all tables in schema api from public, anon, authenticated;
grant select on
  api.member_profiles,
  api.pods,
  api.pod_memberships,
  api.skills,
  api.member_skills
to platform_gateway;

-- ---------------------------------------------------------------------------
-- 4. Shared trigger helpers for the talent schema
-- ---------------------------------------------------------------------------
create or replace function talent.touch_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Stops any update or delete on append-only tables.
create or replace function talent.forbid_change()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'talent.% is append-only', tg_table_name;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Member visibility to employers
-- ---------------------------------------------------------------------------
create table if not exists talent.member_visibility (
  member_id      uuid primary key references public.members (id) on delete cascade,
  level          text not null default 'visible'
                 constraint member_visibility_level_check
                 check (level in ('hidden', 'visible', 'open')),
  set_by         text not null
                 constraint member_visibility_set_by_check
                 check (set_by in ('seed', 'member', 'staff')),
  notice_version text
                 constraint member_visibility_notice_check
                 check (notice_version is null or char_length(notice_version) <= 40),
  set_at         timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists member_visibility_level_idx
  on talent.member_visibility (level);

drop trigger if exists member_visibility_touch on talent.member_visibility;
create trigger member_visibility_touch
  before update on talent.member_visibility
  for each row execute function talent.touch_updated_at();

-- Every setting and every change, kept for the member and for audit.
create table if not exists talent.member_visibility_history (
  id             bigint generated always as identity primary key,
  member_id      uuid not null references public.members (id) on delete cascade,
  level          text not null,
  set_by         text not null,
  notice_version text,
  changed_at     timestamptz not null default now()
);

create index if not exists member_visibility_history_member_idx
  on talent.member_visibility_history (member_id, changed_at desc);

drop trigger if exists member_visibility_history_append_only on talent.member_visibility_history;
create trigger member_visibility_history_append_only
  before update on talent.member_visibility_history
  for each row execute function talent.forbid_change();

-- Writes the history row. Security definer so the gateway needs no insert
-- right on the history table itself. Deletes come only from member deletion
-- (on delete cascade), which this trigger does not block.
create or replace function talent.record_visibility_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if tg_op = 'INSERT'
     or new.level is distinct from old.level
     or new.notice_version is distinct from old.notice_version then
    insert into talent.member_visibility_history (member_id, level, set_by, notice_version, changed_at)
    values (new.member_id, new.level, new.set_by, new.notice_version, now());
  end if;
  return new;
end $$;

revoke all on function talent.record_visibility_change() from public;

drop trigger if exists member_visibility_record on talent.member_visibility;
create trigger member_visibility_record
  after insert or update on talent.member_visibility
  for each row execute function talent.record_visibility_change();

-- The setting for EVERY member, including people who join after this file
-- runs and have no row yet: their default follows their ETEN public profile
-- switch. A member with no profile row counts as hidden.
create or replace view talent.member_visibility_effective as
select
  m.id as member_id,
  coalesce(
    v.level,
    case when coalesce(p.profile_public, false) then 'visible' else 'hidden' end
  ) as level,
  (v.member_id is not null) as is_explicit,
  v.notice_version,
  v.set_at
from public.members m
left join public.profiles p on p.member_id = m.id
left join talent.member_visibility v on v.member_id = m.id;

-- Seed the starting state for existing members (recorded as set_by = seed,
-- no notice version yet). Re-running never overwrites a later choice.
insert into talent.member_visibility (member_id, level, set_by)
select
  m.id,
  case when coalesce(p.profile_public, false) then 'visible' else 'hidden' end,
  'seed'
from public.members m
left join public.profiles p on p.member_id = m.id
on conflict (member_id) do nothing;

-- ---------------------------------------------------------------------------
-- 6. Audit log (append-only; every write and every employer read)
-- Actor and subject are kept as plain IDs, without foreign keys, so the
-- trail survives for its retention period (at least 2 years) even after an
-- account is deleted. No IP addresses or request bodies are stored.
-- ---------------------------------------------------------------------------
create table if not exists talent.audit_log (
  id              bigint generated always as identity primary key,
  at              timestamptz not null default now(),
  actor_id        uuid,
  actor_kind      text not null
                  constraint audit_log_actor_kind_check
                  check (actor_kind in ('member', 'employer', 'staff', 'service', 'system')),
  action          text not null
                  constraint audit_log_action_check
                  check (action ~ '^[a-z][a-z0-9_.]{2,79}$'),
  subject_type    text
                  constraint audit_log_subject_type_check
                  check (subject_type is null or subject_type ~ '^[a-z][a-z0-9_]{1,39}$'),
  subject_id      text
                  constraint audit_log_subject_id_check
                  check (subject_id is null or char_length(subject_id) <= 100),
  organisation_id uuid,
  request_id      text
                  constraint audit_log_request_id_check
                  check (request_id is null or char_length(request_id) <= 100),
  details         jsonb not null default '{}'::jsonb
                  constraint audit_log_details_size_check
                  check (pg_column_size(details) <= 4096)
);

create index if not exists audit_log_subject_idx
  on talent.audit_log (subject_type, subject_id, at desc);
create index if not exists audit_log_actor_idx
  on talent.audit_log (actor_id, at desc);
create index if not exists audit_log_organisation_idx
  on talent.audit_log (organisation_id, at desc)
  where organisation_id is not null;

drop trigger if exists audit_log_append_only on talent.audit_log;
create trigger audit_log_append_only
  before update or delete on talent.audit_log
  for each row execute function talent.forbid_change();

-- ---------------------------------------------------------------------------
-- 7. Row security and grants
-- RLS is on for every talent table. anon and authenticated have no grants
-- and no policies, so they see nothing. platform_gateway does not bypass
-- RLS, so it gets explicit policies limited to what its grants allow.
-- ---------------------------------------------------------------------------
alter table talent.member_visibility enable row level security;
alter table talent.member_visibility_history enable row level security;
alter table talent.audit_log enable row level security;

revoke all on all tables in schema talent from public, anon, authenticated;
revoke all on all sequences in schema talent from public, anon, authenticated;

grant select, insert, update on talent.member_visibility to platform_gateway;
grant select on talent.member_visibility_history to platform_gateway;
grant select on talent.member_visibility_effective to platform_gateway;
grant select, insert on talent.audit_log to platform_gateway;

drop policy if exists member_visibility_gateway on talent.member_visibility;
create policy member_visibility_gateway on talent.member_visibility
  for all to platform_gateway
  using (true) with check (true);

drop policy if exists member_visibility_history_gateway on talent.member_visibility_history;
create policy member_visibility_history_gateway on talent.member_visibility_history
  for select to platform_gateway
  using (true);

drop policy if exists audit_log_gateway_read on talent.audit_log;
create policy audit_log_gateway_read on talent.audit_log
  for select to platform_gateway
  using (true);

drop policy if exists audit_log_gateway_insert on talent.audit_log;
create policy audit_log_gateway_insert on talent.audit_log
  for insert to platform_gateway
  with check (true);

-- ---------------------------------------------------------------------------
-- 8. Checks (read the results after running)
-- ---------------------------------------------------------------------------
-- a) Visibility seed: every member has a row; how many start visible.
select count(*)                                    as members,
       count(*) filter (where v.level = 'visible') as start_visible,
       count(*) filter (where v.level = 'hidden')  as start_hidden,
       count(*) filter (where v.member_id is null) as without_row
from public.members m
left join talent.member_visibility v on v.member_id = m.id;

-- b) The gateway role: expect rolcanlogin = false (login is turned on in step 4)
--    and rolbypassrls = false.
select rolname, rolcanlogin, rolbypassrls, rolsuper, rolconnlimit
from pg_roles
where rolname = 'platform_gateway';

-- c) Everything platform_gateway can touch. Expect only api.* views and the
--    four talent objects above.
select table_schema, table_name, string_agg(privilege_type, ', ' order by privilege_type) as rights
from information_schema.role_table_grants
where grantee = 'platform_gateway'
group by table_schema, table_name
order by table_schema, table_name;

-- d) What platform_gateway can NOT touch. Expect every column to be false.
select has_table_privilege('platform_gateway', 'public.members', 'select')       as members,
       has_table_privilege('platform_gateway', 'public.profiles', 'select')      as profiles,
       has_table_privilege('platform_gateway', 'public.member_skills', 'update') as member_skills_write,
       has_table_privilege('platform_gateway', 'auth.users', 'select')           as auth_users,
       has_schema_privilege('anon', 'talent', 'usage')                           as anon_talent,
       has_schema_privilege('authenticated', 'api', 'usage')                     as authenticated_api;

-- e) The views return every row (not zero because of row security).
--    Expect each pair of numbers to match.
select (select count(*) from api.member_profiles) as profiles_via_view,
       (select count(*) from public.profiles p join public.members m on m.id = p.member_id) as profiles_in_table,
       (select count(*) from api.member_skills)   as member_skills_via_view,
       (select count(*) from public.member_skills) as member_skills_in_table;

-- ============================================================================
-- ROLLBACK (manual, only if this step must be undone; deletes Talent data):
--
--   drop schema if exists talent cascade;
--   drop schema if exists api cascade;
--   drop role if exists platform_gateway;
--
-- Dropping the two schemas removes every grant the role holds, so the role
-- can then be dropped. Nothing in the ETEN tables needs undoing: this file
-- only adds.
-- ============================================================================
