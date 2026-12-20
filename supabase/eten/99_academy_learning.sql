-- ============================================================================
-- 99  ETEN Talent: learning from ETEN Academy
-- ----------------------------------------------------------------------------
-- Run AFTER 98. Idempotent (safe to re-run).
--
-- Read-only copies of what the Academy reports, so Talent stays fast while
-- the Academy server sleeps. The Academy stays the only source of truth.
--
--   1. talent.academy_programmes: the published catalogue, copied every hour.
--   2. talent.academy_learning: where a member is on each programme, from
--      signed events. No payment details. Ended enrolments keep a row, so a
--      late message cannot bring them back; they are never shown.
--   3. talent.academy_credentials: capabilities and certificates the Academy
--      issued, and whether they were revoked. They do not change any skill
--      level here: that needs the staff mapping, which comes next.
-- A member sees only their own rows; employers never read these tables.
-- Removing a member removes their rows. No ETEN table, view or policy changes.
--
-- Rollback:
--   drop table if exists talent.academy_credentials;
--   drop table if exists talent.academy_learning;
--   drop table if exists talent.academy_programmes;
-- ============================================================================

begin;

create table if not exists talent.academy_programmes (
  slug           text primary key check (char_length(slug) <= 120),
  title          text not null,
  kind           text not null check (kind in ('programme', 'short_course')),
  level          text,
  track_slug     text,
  track_name     text,
  summary        text,
  duration       text,
  enrolment_open boolean not null default false,
  price_kobo     bigint check (price_kobo >= 0),
  synced_at      timestamptz not null default now()
);

create table if not exists talent.academy_learning (
  enrolment_id    uuid primary key,
  member_id       uuid not null references public.members (id) on delete cascade,
  programme_slug  text not null,
  programme_title text not null,
  kind            text not null check (kind in ('programme', 'short_course')),
  status          text not null check (status in ('enrolled', 'in_progress', 'completed', 'ended')),
  lessons_done    integer not null check (lessons_done >= 0),
  lessons_total   integer not null check (lessons_total >= 0),
  enrolled_at     timestamptz not null,
  completed_at    timestamptz,
  -- When it happened in the Academy: an older message never replaces a newer one
  event_at        timestamptz not null,
  updated_at      timestamptz not null default now()
);
create index if not exists academy_learning_member_idx on talent.academy_learning (member_id);

create table if not exists talent.academy_credentials (
  credential_id   text primary key check (char_length(credential_id) <= 40),
  member_id       uuid not null references public.members (id) on delete cascade,
  kind            text not null check (kind in ('capability', 'certificate')),
  -- Null only when the notice of removal arrived before the credential itself
  title           text,
  -- The Academy scale, V1 to V5. It is not the ETEN scale of 1 to 4.
  academy_level   smallint check (academy_level between 1 and 5),
  programme_title text,
  issued_at       timestamptz,
  revoked_at      timestamptz,
  updated_at      timestamptz not null default now()
);
create index if not exists academy_credentials_member_idx on talent.academy_credentials (member_id);

alter table talent.academy_programmes enable row level security;
alter table talent.academy_learning enable row level security;
alter table talent.academy_credentials enable row level security;
revoke all on talent.academy_programmes, talent.academy_learning, talent.academy_credentials from public, anon, authenticated;
grant select, insert, update, delete on talent.academy_programmes to platform_gateway;
grant select, insert, update on talent.academy_learning, talent.academy_credentials to platform_gateway;

drop policy if exists academy_programmes_gateway on talent.academy_programmes;
create policy academy_programmes_gateway on talent.academy_programmes
  for all to platform_gateway using (true) with check (true);
drop policy if exists academy_learning_gateway on talent.academy_learning;
create policy academy_learning_gateway on talent.academy_learning
  for all to platform_gateway using (true) with check (true);
drop policy if exists academy_credentials_gateway on talent.academy_credentials;
create policy academy_credentials_gateway on talent.academy_credentials
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): the first two should be true, the last false.
select
  to_regclass('talent.academy_credentials') is not null as has_learning,
  has_table_privilege('platform_gateway', 'talent.academy_learning', 'update') as gateway_can_save,
  has_table_privilege('authenticated', 'talent.academy_learning', 'select') as public_can_read;
