-- ============================================================================
-- ETEN - 79 - ETEN Talent: phone number and gender for members (17 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 78. Idempotent (safe to re-run).
--
-- Owner decision (17 Dec 2026): every ETEN Talent member must give a phone
-- number and their gender (male or female).
--
--   Phone   reuses public.member_contact.phone (file 59), the private phone
--           ETEN already asks for. One record for both apps: Talent asks
--           only when it is missing (for example bulk-imported members).
--   Gender  a new private column, public.member_contact.gender, next to the
--           phone. Only the member (row security from file 59) and ETEN staff
--           through the server can read it. ETEN Women in Tech work may use
--           it. Employers NEVER see it, and employer search never uses it.
--
-- The one change to an existing ETEN table: member_contact gets a nullable
-- gender column. ETEN code that reads member_contact is unaffected.
--
-- The gateway (platform_gateway) gets no grant on member_contact itself. It
-- gets two functions that only ever touch the row of the member whose id it
-- passes (the id comes from the verified sign-in token):
--   api.member_details(member)                    read phone, gender, consent
--   api.set_member_details(member, phone, gender) save them and record consent
-- ============================================================================

do $$
begin
  if to_regclass('public.member_contact') is null then
    raise exception 'public.member_contact not found: run file 59 first';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'platform_gateway') then
    raise exception 'platform_gateway not found: run file 78 first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Gender column (private, like the phone)
-- ---------------------------------------------------------------------------
alter table public.member_contact
  add column if not exists gender text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'member_contact_gender_check'
      and conrelid = 'public.member_contact'::regclass
  ) then
    alter table public.member_contact
      add constraint member_contact_gender_check
      check (gender is null or gender in ('female', 'male'));
  end if;
end $$;

comment on column public.member_contact.gender is
  'female or male. Private: the member and ETEN staff only. Never shown to employers or used in employer search.';

-- ---------------------------------------------------------------------------
-- 2. Read: the signed-in member's own phone, gender and consent date
-- ---------------------------------------------------------------------------
create or replace function api.member_details(p_member uuid)
returns table (phone text, gender text, consent_at timestamptz)
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select c.phone, c.gender, c.consent_at
  from public.member_contact c
  where c.member_id = p_member;
$$;

-- ---------------------------------------------------------------------------
-- 3. Write: save phone and gender, and record consent
-- ---------------------------------------------------------------------------
-- The gateway checks the values first; the function checks them again so a
-- bad value can never reach the table. Phone is E.164 (+ and 8 to 15 digits),
-- the same format ETEN stores. consent_at records the moment the member ticked
-- the consent box, which the gateway requires.
create or replace function api.set_member_details(p_member uuid, p_phone text, p_gender text)
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
begin
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'invalid phone' using errcode = '22023';
  end if;
  if p_gender is null or p_gender not in ('female', 'male') then
    raise exception 'invalid gender' using errcode = '22023';
  end if;
  if not exists (select 1 from public.members m where m.id = p_member and m.status = 'active') then
    raise exception 'no active member' using errcode = '42501';
  end if;

  insert into public.member_contact (member_id, phone, gender, consent_at)
  values (p_member, p_phone, p_gender, now())
  on conflict (member_id) do update
    set phone      = excluded.phone,
        gender     = excluded.gender,
        consent_at = excluded.consent_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Grants: the gateway may call the two functions, nobody else
-- ---------------------------------------------------------------------------
revoke all on function api.member_details(uuid) from public, anon, authenticated;
revoke all on function api.set_member_details(uuid, text, text) from public, anon, authenticated;
grant execute on function api.member_details(uuid) to platform_gateway;
grant execute on function api.set_member_details(uuid, text, text) to platform_gateway;

-- ---------------------------------------------------------------------------
-- 5. Checks (read the results after running)
-- ---------------------------------------------------------------------------
-- a) How many members already have each detail. Members without both will be
--    asked for them the first time they sign in to ETEN Talent.
select count(*)                                          as members,
       count(c.phone)                                    as with_phone,
       count(c.gender)                                   as with_gender,
       count(*) filter (where c.phone is null)           as missing_phone
from public.members m
left join public.member_contact c on c.member_id = m.id
where m.status = 'active';

-- b) Who can call the functions. Expect true, false, false for each.
select has_function_privilege('platform_gateway', 'api.member_details(uuid)', 'execute')               as gateway_read,
       has_function_privilege('anon', 'api.member_details(uuid)', 'execute')                           as anon_read,
       has_function_privilege('authenticated', 'api.set_member_details(uuid, text, text)', 'execute')  as authenticated_write;

-- c) The gateway still cannot touch member_contact directly. Expect false.
select has_table_privilege('platform_gateway', 'public.member_contact', 'select') as gateway_table_read;

-- ============================================================================
-- ROLLBACK (manual, only if this step must be undone; deletes gender data):
--
--   drop function if exists api.set_member_details(uuid, text, text);
--   drop function if exists api.member_details(uuid);
--   alter table public.member_contact drop constraint if exists member_contact_gender_check;
--   alter table public.member_contact drop column if exists gender;
--
-- Phone numbers saved through Talent stay in member_contact, where ETEN
-- expects them.
-- ============================================================================
