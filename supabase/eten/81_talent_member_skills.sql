-- ============================================================================
-- ETEN - 81 - ETEN Talent: My skills (18 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 76 and 78. Idempotent (safe to re-run).
--
-- Members rate their own skills in ETEN Talent on the four-level scale from
-- file 76 (member_skills.declared_level: 1 Beginner, 2 Intermediate,
-- 3 Advanced, 4 Expert). It is the SAME skills list as the ETEN profile: a
-- skill added or removed in Talent shows on ETEN too, and the other way
-- round. ETEN saves profile skills by adding and removing only what changed,
-- so a rating given in Talent survives an ETEN profile edit.
--
-- No table changes. The gateway (platform_gateway) gets two functions that
-- only touch the rows of the member whose id it passes (from the verified
-- sign-in token):
--   api.set_member_skill(member, skill, level or null)  add a skill and/or rate it
--   api.remove_member_skill(member, skill)               remove it
-- The presales column member_skills.level is never touched.
--
-- Rollback:
--   drop function if exists api.set_member_skill(uuid, uuid, smallint);
--   drop function if exists api.remove_member_skill(uuid, uuid);
-- ============================================================================

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'member_skills' and column_name = 'declared_level'
  ) then
    raise exception 'member_skills.declared_level not found: run file 76 first';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'platform_gateway') then
    raise exception 'platform_gateway not found: run file 78 first';
  end if;
end $$;

-- Adds the skill if the member does not have it yet (at most 60 skills, the
-- same cap as the ETEN profile), and sets the rating. A null level adds the
-- skill without a rating, or clears the rating of a skill already listed.
create or replace function api.set_member_skill(p_member uuid, p_skill uuid, p_level smallint)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if not exists (select 1 from public.members m where m.id = p_member and m.status = 'active') then
    raise exception 'member is not active' using errcode = '42501';
  end if;
  if p_level is not null and (p_level < 1 or p_level > 4) then
    raise exception 'level must be 1 to 4' using errcode = '22023';
  end if;

  if exists (select 1 from public.member_skills ms where ms.member_id = p_member and ms.skill_id = p_skill) then
    update public.member_skills
       set declared_level = p_level
     where member_id = p_member and skill_id = p_skill;
    return;
  end if;

  if not exists (select 1 from public.skills s where s.id = p_skill and s.is_active) then
    raise exception 'skill is not available' using errcode = '22023';
  end if;
  if (select count(*) from public.member_skills ms where ms.member_id = p_member) >= 60 then
    raise exception 'skill limit reached' using errcode = '54000';
  end if;

  insert into public.member_skills (member_id, skill_id, declared_level)
  values (p_member, p_skill, p_level);
end $$;

create or replace function api.remove_member_skill(p_member uuid, p_skill uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if not exists (select 1 from public.members m where m.id = p_member and m.status = 'active') then
    raise exception 'member is not active' using errcode = '42501';
  end if;
  delete from public.member_skills where member_id = p_member and skill_id = p_skill;
end $$;

revoke all on function api.set_member_skill(uuid, uuid, smallint) from public, anon, authenticated;
revoke all on function api.remove_member_skill(uuid, uuid) from public, anon, authenticated;
grant execute on function api.set_member_skill(uuid, uuid, smallint) to platform_gateway;
grant execute on function api.remove_member_skill(uuid, uuid) to platform_gateway;

-- ---------------------------------------------------------------------------
-- Check (the SQL editor shows this result)
-- ---------------------------------------------------------------------------
select
  has_function_privilege('platform_gateway', 'api.set_member_skill(uuid, uuid, smallint)', 'execute') as gateway_can_rate,
  has_table_privilege('platform_gateway', 'public.member_skills', 'update') as gateway_table_write,
  (select count(*) from public.member_skills where declared_level is not null) as rated_skills_so_far;
