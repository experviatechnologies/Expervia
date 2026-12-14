-- ============================================================================
-- ETEN - 74 - Referral stages, recorded automatically (step 3 of 6) (14 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 73. Idempotent (safe to re-run).
--
-- Follows each referred member through onboarding so Pod Leaders are measured
-- on the people they bring in, not on sign-ups. Each stage is recorded once
-- (unique per referral), from data the platform already keeps:
--
--   registered              signed up through the link (written at sign-up)
--   activated               signed in for the first time THEMSELVES (an
--                           account staff activated by hand doesn't count)
--   details_completed       phone, location, years of experience, consent
--                           and name given (the dashboard's "complete")
--   pod_joined              in at least one specialist pod
--   certification_verified  at least one certification verified by staff
--   identity_verified       identity check approved by staff
--
-- "validated" from SQL 73 is dropped: it means choosing a pod, the same as
-- pod_joined.
--
-- Triggers on the source tables call referral_sync_events(member), which
-- checks every stage against current data and adds any that are missing, so
-- it is correct whichever screen or script changed the data. Members with no
-- referral cost one indexed lookup and nothing else.
-- ============================================================================

alter table public.referral_events
  drop constraint if exists referral_events_event_check;
delete from public.referral_events where event = 'validated';
alter table public.referral_events
  add constraint referral_events_event_check
  check (event in ('registered','activated','details_completed','pod_joined',
                   'certification_verified','identity_verified'));

-- ---------------------------------------------------------------------------
-- The one function that records stages
-- ---------------------------------------------------------------------------
create or replace function public.referral_sync_events(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_attr uuid;
  v_at   timestamptz;
begin
  select id into v_attr
  from public.referral_attributions
  where referred_member_id = p_member;
  if v_attr is null then return; end if;

  -- Signed in themselves at least once.
  if exists (
    select 1 from auth.users u
    where u.id = p_member and u.last_sign_in_at is not null
  ) then
    insert into public.referral_events (attribution_id, referred_member_id, event, source)
    values (v_attr, p_member, 'activated', 'sign_in')
    on conflict (attribution_id, event) do nothing;
  end if;

  -- The details that count toward "complete" on the dashboard.
  if exists (
    select 1
    from public.profiles p
    join public.member_contact c on c.member_id = p.member_id
    where p.member_id = p_member
      and coalesce(trim(p.full_name), '') <> ''
      and coalesce(trim(p.location), '') <> ''
      and p.years_experience is not null
      and coalesce(trim(c.phone), '') <> ''
      and c.consent_at is not null
  ) then
    insert into public.referral_events (attribution_id, referred_member_id, event, source)
    values (v_attr, p_member, 'details_completed', 'details')
    on conflict (attribution_id, event) do nothing;
  end if;

  -- In a specialist pod (the Main Community doesn't count).
  select min(pm.joined_at) into v_at
  from public.pod_memberships pm
  join public.pods p on p.id = pm.pod_id
  where pm.member_id = p_member and not p.is_main;
  if v_at is not null then
    insert into public.referral_events (attribution_id, referred_member_id, event, source, event_at)
    values (v_attr, p_member, 'pod_joined', 'pods', greatest(v_at, (
      select attributed_at from public.referral_attributions where id = v_attr)))
    on conflict (attribution_id, event) do nothing;
  end if;

  -- A certification verified by staff.
  if exists (
    select 1 from public.certifications
    where member_id = p_member and verification_status = 'verified'
  ) then
    insert into public.referral_events (attribution_id, referred_member_id, event, source)
    values (v_attr, p_member, 'certification_verified', 'certifications')
    on conflict (attribution_id, event) do nothing;
  end if;

  -- Identity check approved.
  if exists (
    select 1 from public.member_verifications
    where member_id = p_member and kind = 'identity' and status = 'verified'
  ) then
    insert into public.referral_events (attribution_id, referred_member_id, event, source)
    values (v_attr, p_member, 'identity_verified', 'verifications')
    on conflict (attribution_id, event) do nothing;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Tables keyed by member_id.
create or replace function public.referral_sync_from_member_row()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.referral_attributions
             where referred_member_id = new.member_id) then
    perform public.referral_sync_events(new.member_id);
  end if;
  return null;
end $$;

drop trigger if exists profiles_referral_stages on public.profiles;
create trigger profiles_referral_stages
  after insert or update on public.profiles
  for each row execute function public.referral_sync_from_member_row();

drop trigger if exists member_contact_referral_stages on public.member_contact;
create trigger member_contact_referral_stages
  after insert or update on public.member_contact
  for each row execute function public.referral_sync_from_member_row();

drop trigger if exists pod_memberships_referral_stages on public.pod_memberships;
create trigger pod_memberships_referral_stages
  after insert on public.pod_memberships
  for each row execute function public.referral_sync_from_member_row();

drop trigger if exists certifications_referral_stages on public.certifications;
create trigger certifications_referral_stages
  after insert or update of verification_status on public.certifications
  for each row execute function public.referral_sync_from_member_row();

drop trigger if exists member_verifications_referral_stages on public.member_verifications;
create trigger member_verifications_referral_stages
  after insert or update of status on public.member_verifications
  for each row execute function public.referral_sync_from_member_row();

-- First sign-in (auth.users is keyed by id).
create or replace function public.referral_sync_on_first_sign_in()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.last_sign_in_at is not null and old.last_sign_in_at is null
     and exists (select 1 from public.referral_attributions
                 where referred_member_id = new.id) then
    perform public.referral_sync_events(new.id);
  end if;
  return null;
end $$;

drop trigger if exists on_auth_user_referral_stages on auth.users;
create trigger on_auth_user_referral_stages
  after update of last_sign_in_at on auth.users
  for each row execute function public.referral_sync_on_first_sign_in();

-- A new referral (sign-up, or a manual credit later) picks up stages the
-- member has already reached.
create or replace function public.referral_sync_on_attribution()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.referral_sync_events(new.referred_member_id);
  return null;
end $$;

drop trigger if exists referral_attributions_stages on public.referral_attributions;
create trigger referral_attributions_stages
  after insert on public.referral_attributions
  for each row execute function public.referral_sync_on_attribution();

-- ---------------------------------------------------------------------------
-- Backfill: bring every existing referral up to date
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select referred_member_id from public.referral_attributions loop
    perform public.referral_sync_events(r.referred_member_id);
  end loop;
end $$;
