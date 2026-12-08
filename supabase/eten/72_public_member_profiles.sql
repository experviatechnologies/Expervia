-- ============================================================================
-- ETEN - 72 - Public member profiles (/experts/<handle>) (30 Nov 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 71. Idempotent (safe to re-run).
--
-- Every ETEN member gets a public, search-indexable profile page, like a
-- LinkedIn profile. Owner decision (30 Nov 2026): AUTOMATIC for now, so
-- profiles are public by default and a member can switch theirs off.
--
--   profiles.public_handle    the address: /experts/<handle>. Lower-case slug,
--                             unique. Set for every member here and for new
--                             members by trigger. Stable: renaming yourself
--                             does not change it (links and search results
--                             would break).
--   profiles.profile_public   true = shown publicly (default). The member's
--                             opt-out switch.
--
-- What "public" covers is decided in the app, not here: only ACTIVE members
-- who have CLAIMED their account (signed in at least once) are shown, the same
-- rule that hides unclaimed profiles from other members today (03_rls.sql).
-- Only profile fields are published (name, photo, headline, job title,
-- location, experience, bio, pod, verified certifications). Phone, email and
-- CV are never published: they are not on profiles.
--
-- Public pages read through the server (service_role), so anon still has no
-- access to any ETEN table. A member can already update their own profile row
-- (profiles_update_self); the format check and unique index guard handles.
-- ============================================================================

alter table public.profiles
  add column if not exists public_handle text,
  add column if not exists profile_public boolean not null default true;

alter table public.profiles
  drop constraint if exists profiles_public_handle_format;
alter table public.profiles
  add constraint profiles_public_handle_format
    check (public_handle is null or public_handle ~ '^[a-z0-9][a-z0-9-]{1,47}$');

create unique index if not exists profiles_public_handle_unique
  on public.profiles (public_handle)
  where public_handle is not null;

-- Lists of public profiles (directory, sitemap).
create index if not exists profiles_public_idx
  on public.profiles (profile_public)
  where public_handle is not null;

-- ----------------------------------------------------------------------------
-- A free handle from a name: "Adaeze Okafor-Bello" -> adaeze-okafor-bello,
-- then -2, -3 ... when taken. Accented letters are folded where Postgres's
-- built-in translate() covers them; anything else becomes a hyphen.
-- ----------------------------------------------------------------------------
create or replace function public.make_public_handle(
  p_name text,
  p_member uuid
) returns text
language plpgsql
as $$
declare
  base text;
  candidate text;
  n int := 1;
begin
  base := lower(coalesce(p_name, ''));
  -- Drop combining accent marks (Yoruba tone marks: ọ̀ -> ọ).
  base := regexp_replace(normalize(base, NFD), '[\u0300-\u036f]', '', 'g');
  base := translate(base,
    'àáâãäåèéêëìíîïòóôõöùúûüýÿñçọụẹṣ',
    'aaaaaaeeeeiiiiooooouuuuyyncoues');
  base := regexp_replace(base, '[^a-z0-9]+', '-', 'g');
  base := trim(both '-' from base);
  base := left(base, 40);
  base := trim(both '-' from base);
  if length(base) < 2 then
    base := 'member';
  end if;

  candidate := base;
  while exists (
    select 1 from public.profiles
    where public_handle = candidate and member_id <> p_member
  ) loop
    n := n + 1;
    candidate := base || '-' || n;
  end loop;
  return candidate;
end;
$$;

-- New profiles get a handle automatically.
create or replace function public.profiles_set_public_handle()
returns trigger
language plpgsql
as $$
begin
  if new.public_handle is null then
    new.public_handle := public.make_public_handle(new.full_name, new.member_id);
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_public_handle on public.profiles;
create trigger profiles_public_handle
  before insert on public.profiles
  for each row execute function public.profiles_set_public_handle();

-- ----------------------------------------------------------------------------
-- Backfill. Mentors keep the handle they already chose for their booking
-- link (45), so their two addresses match; everyone else gets one from
-- their name. Oldest members first, so earlier members get the plain name.
-- ----------------------------------------------------------------------------
update public.profiles p
set public_handle = mp.handle
from public.mentor_profiles mp
where mp.member_id = p.member_id
  and p.public_handle is null
  and mp.handle is not null
  and mp.handle ~ '^[a-z0-9][a-z0-9-]{1,47}$'
  and not exists (
    select 1 from public.profiles o
    where o.public_handle = mp.handle and o.member_id <> p.member_id
  );

do $$
declare
  r record;
begin
  for r in
    select p.member_id, p.full_name
    from public.profiles p
    join public.members m on m.id = p.member_id
    where p.public_handle is null
    order by m.created_at, p.member_id
  loop
    update public.profiles
    set public_handle = public.make_public_handle(r.full_name, r.member_id)
    where member_id = r.member_id;
  end loop;
end $$;

-- Check: every profile has a handle; how many will show publicly.
select count(*)                                          as profiles,
       count(*) filter (where p.public_handle is null)   as without_handle,
       count(*) filter (
         where p.profile_public
           and m.status = 'active'
           and m.claimed_at is not null
       )                                                 as will_be_public
from public.profiles p
join public.members m on m.id = p.member_id;
