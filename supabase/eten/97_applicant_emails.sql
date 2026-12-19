-- ============================================================================
-- 97  Expervia Recruiter: emails to Academy applicants (Phase 5 step 2)
-- ----------------------------------------------------------------------------
-- Run AFTER 96. Idempotent (safe to re-run).
--
--   1. talent.emails: the queue of emails to send. One row per email, written
--      in the same transaction as the change it is about, and sent once by the
--      gateway through Resend. It holds no address and no text: both are read
--      from the application when the email is sent. Rows go after 90 days.
--   2. talent.application_events.message: an optional message staff write to
--      the applicant when they move an application. The applicant sees it, so
--      it is kept apart from the internal reason.
-- No ETEN table, view or policy is changed. No row is changed.
--
-- Rollback:
--   drop table if exists talent.emails;
--   alter table talent.application_events drop column if exists message;
-- ============================================================================

begin;

alter table talent.application_events add column if not exists message text;
alter table talent.application_events drop constraint if exists application_events_message_check;
alter table talent.application_events add constraint application_events_message_check
  check (message is null or char_length(message) between 1 and 1000);

create table if not exists talent.emails (
  id             uuid primary key default gen_random_uuid(),
  -- Names the one thing this email is about, so it can never be queued twice
  key            text not null unique check (char_length(key) <= 160),
  kind           text not null check (kind in (
                   'received', 'team_new', 'reviewing', 'shortlisted', 'update', 'rejected',
                   'interview', 'interview_moved', 'interview_cancelled', 'offer')),
  application_id uuid not null references talent.applications (id) on delete cascade,
  event_id       bigint references talent.application_events (id) on delete cascade,
  interview_id   uuid references talent.interviews (id) on delete cascade,
  offer_id       uuid references talent.offers (id) on delete cascade,
  status         text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'cancelled')),
  attempts       int not null default 0,
  next_try_at    timestamptz not null default now(),
  -- A short error code from the email service, never an address
  last_error     text check (last_error is null or char_length(last_error) <= 120),
  created_at     timestamptz not null default now(),
  sent_at        timestamptz
);
create index if not exists emails_due_idx on talent.emails (next_try_at) where status = 'pending';
create index if not exists emails_application_idx on talent.emails (application_id, created_at);

alter table talent.emails enable row level security;
revoke all on talent.emails from public, anon, authenticated;
grant select, insert, update, delete on talent.emails to platform_gateway;
drop policy if exists emails_gateway on talent.emails;
create policy emails_gateway on talent.emails for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): all three should be true.
select
  to_regclass('talent.emails') is not null as has_emails,
  has_table_privilege('platform_gateway', 'talent.emails', 'update') as gateway_can_send,
  exists (select 1 from information_schema.columns where table_schema = 'talent'
           and table_name = 'application_events' and column_name = 'message') as has_message;
