-- ============================================================================
-- ETEN - 73 - Pod Leader referral links (step 1 of 6) (14 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 72. Idempotent (safe to re-run).
--
-- Every Pod Leader (Lead or backup leader of a specialist pod) gets one
-- personal referral link for life: https://experviatechnologies.com/r/<CODE>.
-- ETEN records which leader invited each new member and follows that member
-- through onboarding, so leaders are measured on the quality of the people
-- they bring in (activated, details done, in a pod, verified), not clicks.
--
-- Design (adapted from the referral blueprint supplied by management):
--   referral_codes         one code per leader, random "PL-XXXXXX" (no 0/O,
--                          1/I/L), never sequential. Suspended automatically
--                          when the person stops leading any pod, restored
--                          (same code) if they lead again.
--   referral_visits        one row per landing on a valid link. The browser
--                          cookie holds only a random token; we keep its
--                          SHA-256, so nothing the browser sends can name a
--                          different leader. No IP address is stored.
--   referral_attributions  the one referrer of a member (first valid link
--                          wins, never overwritten). 'under_review' holds
--                          suspicious sign-ups out of the counts until staff
--                          decide; 'void' removes one.
--   referral_events        onboarding milestones, each recorded at most once.
--
-- No credit for people leaders brought in before this system (management
-- decision 14 Dec 2026): nothing is backfilled into attributions.
--
-- All four tables are server-only: RLS on, no policies. Pages and routes read
-- and write through the server (service_role) after their own checks.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.referral_codes (
  id                 uuid primary key default gen_random_uuid(),
  member_id          uuid not null unique references public.members (id) on delete cascade,
  code               text not null unique
                     constraint referral_codes_code_format check (code ~ '^[A-Z0-9-]{4,20}$'),
  status             text not null default 'active'
                     constraint referral_codes_status_check check (status in ('active','suspended')),
  status_reason      text,
  status_changed_at  timestamptz,
  status_changed_by  uuid references public.members (id) on delete set null,
  created_at         timestamptz not null default now()
);

create table if not exists public.referral_visits (
  id                   uuid primary key default gen_random_uuid(),
  code_id              uuid not null references public.referral_codes (id) on delete cascade,
  -- captured: this browser now carries the referral (cookie issued)
  -- returning_member: an already signed-in member opened the link
  -- ignored_existing: the browser already carried a different leader's link
  outcome              text not null
                       constraint referral_visits_outcome_check
                       check (outcome in ('captured','returning_member','ignored_existing')),
  token_hash           text unique,
  landing_path         text,
  campaign_source      text,
  campaign_medium      text,
  campaign_name        text,
  expires_at           timestamptz,
  converted_member_id  uuid references public.members (id) on delete set null,
  converted_at         timestamptz,
  visited_at           timestamptz not null default now()
);
create index if not exists referral_visits_code_time_idx
  on public.referral_visits (code_id, visited_at);

create table if not exists public.referral_attributions (
  id                  uuid primary key default gen_random_uuid(),
  referred_member_id  uuid not null unique references public.members (id) on delete cascade,
  referrer_member_id  uuid not null references public.members (id) on delete cascade,
  code_id             uuid references public.referral_codes (id) on delete set null,
  visit_id            uuid references public.referral_visits (id) on delete set null,
  method              text not null default 'link'
                      constraint referral_attributions_method_check check (method in ('link','manual')),
  status              text not null default 'active'
                      constraint referral_attributions_status_check
                      check (status in ('active','under_review','void')),
  flags               text[] not null default '{}',
  attributed_at       timestamptz not null default now(),
  reviewed_by         uuid references public.members (id) on delete set null,
  reviewed_at         timestamptz,
  review_reason       text,
  constraint referral_attributions_not_self check (referred_member_id <> referrer_member_id)
);
create index if not exists referral_attributions_referrer_idx
  on public.referral_attributions (referrer_member_id, attributed_at);
create index if not exists referral_attributions_status_idx
  on public.referral_attributions (status);

create table if not exists public.referral_events (
  id                  uuid primary key default gen_random_uuid(),
  attribution_id      uuid not null references public.referral_attributions (id) on delete cascade,
  referred_member_id  uuid not null references public.members (id) on delete cascade,
  event               text not null
                      constraint referral_events_event_check
                      check (event in ('registered','activated','details_completed','pod_joined','certification_verified','validated')),
  source              text,
  event_at            timestamptz not null default now(),
  constraint referral_events_once unique (attribution_id, event)
);
create index if not exists referral_events_event_time_idx
  on public.referral_events (event, event_at);

alter table public.referral_codes        enable row level security;
alter table public.referral_visits       enable row level security;
alter table public.referral_attributions enable row level security;
alter table public.referral_events       enable row level security;

-- ---------------------------------------------------------------------------
-- Codes: random, unambiguous alphabet, from cryptographic randomness
-- ---------------------------------------------------------------------------
create or replace function public.new_referral_code()
returns text language plpgsql volatile as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  bytes bytea := uuid_send(gen_random_uuid());
  out text := 'PL-';
begin
  for i in 0..5 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % length(alphabet)) + 1, 1);
  end loop;
  return out;
end $$;

-- A Pod Leader: active, activated member who is Lead or backup leader of at
-- least one specialist pod (the Main Community has no leadership).
create or replace function public.is_pod_leader(p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.pod_memberships pm
    join public.pods p on p.id = pm.pod_id
    join public.members m on m.id = pm.member_id
    where pm.member_id = p_member
      and pm.role_in_pod in ('lead','co_lead')
      and coalesce(p.is_main, false) = false
      and m.status = 'active'
      and m.claimed_at is not null
  );
$$;

-- Give a leader their code (create, or restore one suspended only because
-- the role was removed), or suspend the code of someone no longer leading.
-- A code staff suspended for another reason stays suspended.
create or replace function public.sync_referral_code(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_code public.referral_codes%rowtype;
  v_try int := 0;
begin
  select * into v_code from public.referral_codes where member_id = p_member;

  if public.is_pod_leader(p_member) then
    if not found then
      loop
        v_try := v_try + 1;
        begin
          insert into public.referral_codes (member_id, code)
          values (p_member, public.new_referral_code());
          exit;
        exception when unique_violation then
          -- Code collision (retry) or a concurrent insert for this member.
          if exists (select 1 from public.referral_codes where member_id = p_member) then
            exit;
          end if;
          if v_try >= 8 then raise; end if;
        end;
      end loop;
    elsif v_code.status = 'suspended' and v_code.status_reason = 'Pod Leader role removed' then
      update public.referral_codes
        set status = 'active', status_reason = 'Pod Leader role restored',
            status_changed_at = now(), status_changed_by = null
        where id = v_code.id;
    end if;
  elsif found and v_code.status = 'active' then
    update public.referral_codes
      set status = 'suspended', status_reason = 'Pod Leader role removed',
          status_changed_at = now(), status_changed_by = null
      where id = v_code.id;
  end if;
end $$;

-- Keep codes in step with pod leadership, whichever way it changes (admin
-- console, tracker, or a SQL script).
create or replace function public.pod_memberships_sync_referral_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') then
    perform public.sync_referral_code(old.member_id);
  end if;
  if tg_op in ('INSERT','UPDATE') and (tg_op = 'INSERT' or new.member_id <> old.member_id) then
    perform public.sync_referral_code(new.member_id);
  end if;
  return null;
end $$;

drop trigger if exists pod_memberships_referral_code on public.pod_memberships;
create trigger pod_memberships_referral_code
  after insert or update of role_in_pod, member_id or delete on public.pod_memberships
  for each row execute function public.pod_memberships_sync_referral_code();

-- A suspended, deactivated or reactivated account changes leadership too.
create or replace function public.members_sync_referral_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.sync_referral_code(new.id);
  return null;
end $$;

drop trigger if exists members_referral_code on public.members;
create trigger members_referral_code
  after update of status, claimed_at on public.members
  for each row
  when (old.status is distinct from new.status or old.claimed_at is distinct from new.claimed_at)
  execute function public.members_sync_referral_code();

-- ---------------------------------------------------------------------------
-- Backfill: a code for every current Pod Leader
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select distinct pm.member_id
    from public.pod_memberships pm
    where pm.role_in_pod in ('lead','co_lead')
  loop
    perform public.sync_referral_code(r.member_id);
  end loop;
end $$;

-- Check: every current leader and their code.
-- select p.full_name, rc.code, rc.status
-- from public.referral_codes rc join public.profiles p on p.member_id = rc.member_id
-- order by p.full_name;
