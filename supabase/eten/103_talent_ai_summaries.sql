-- ============================================================================
-- 103  ETEN Talent: AI summaries of applications for recruiters
-- ----------------------------------------------------------------------------
-- Run AFTER 102. Idempotent (safe to re-run).
--
--   1. talent.ai_consent: the member's own choice whether employers may use AI
--      to summarise their applications. Off unless the member turns it on.
--   2. talent.ai_summaries: a summary a recruiter asked for, kept so opening it
--      again costs nothing. Deleted when the member turns the choice off, and
--      after 90 days by the gateway's hourly job.
--   3. talent.ai_calls: one row per call to the AI provider, with tokens and
--      cost and never any text. Used for daily limits and the monthly budget.
--   4. talent.ai_reports: recruiters report a summary that is wrong or unfair;
--      Expervia operations staff close them.
-- The AI never scores, ranks or decides; the gateway sends no name, contact
-- details, gender, location or internal notes.
-- No ETEN table, view or policy changes.
--
-- Rollback:
--   drop table if exists talent.ai_reports;
--   drop table if exists talent.ai_summaries;
--   drop table if exists talent.ai_calls;
--   drop table if exists talent.ai_consent;
-- ============================================================================

begin;

create table if not exists talent.ai_consent (
  member_id          uuid primary key references public.members (id) on delete cascade,
  employer_summaries boolean not null default false,
  notice_version     text not null,
  changed_at         timestamptz not null default now()
);

create table if not exists talent.ai_summaries (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references talent.applications (id) on delete cascade,
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  member_id       uuid not null references public.members (id) on delete cascade,
  requested_by    uuid references public.members (id) on delete set null,
  model           text not null,
  prompt_version  text not null,
  input_hash      text not null,
  content         jsonb not null,
  created_at      timestamptz not null default now()
);
create index if not exists ai_summaries_app_idx on talent.ai_summaries (application_id, created_at desc);
create index if not exists ai_summaries_member_idx on talent.ai_summaries (member_id, created_at desc);

create table if not exists talent.ai_calls (
  id              bigserial primary key,
  feature         text not null check (feature in ('application_summary')),
  organisation_id uuid references talent.organisations (id) on delete set null,
  actor_id        uuid references public.members (id) on delete set null,
  outcome         text not null check (outcome in ('ok', 'refused', 'invalid', 'error')),
  model           text,
  input_tokens    integer not null default 0,
  output_tokens   integer not null default 0,
  cost_micros     bigint not null default 0,
  created_at      timestamptz not null default now()
);
create index if not exists ai_calls_month_idx on talent.ai_calls (created_at);
create index if not exists ai_calls_actor_idx on talent.ai_calls (actor_id, created_at);
create index if not exists ai_calls_org_idx on talent.ai_calls (organisation_id, created_at);

create table if not exists talent.ai_reports (
  id              uuid primary key default gen_random_uuid(),
  summary_id      uuid references talent.ai_summaries (id) on delete set null,
  application_id  uuid references talent.applications (id) on delete set null,
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  reporter_id     uuid references public.members (id) on delete set null,
  reason          text not null check (reason in ('inaccurate', 'unfair', 'missing', 'other')),
  note            text check (note is null or char_length(note) <= 1000),
  status          text not null default 'open' check (status in ('open', 'closed')),
  staff_note      text check (staff_note is null or char_length(staff_note) <= 1000),
  closed_by       uuid references public.members (id) on delete set null,
  closed_at       timestamptz,
  created_at      timestamptz not null default now(),
  constraint ai_reports_closed_check check ((status = 'closed') = (closed_at is not null))
);
create index if not exists ai_reports_status_idx on talent.ai_reports (status, created_at desc);

alter table talent.ai_consent enable row level security;
alter table talent.ai_summaries enable row level security;
alter table talent.ai_calls enable row level security;
alter table talent.ai_reports enable row level security;
revoke all on talent.ai_consent, talent.ai_summaries, talent.ai_calls, talent.ai_reports
  from public, anon, authenticated;
grant select, insert, update, delete on talent.ai_consent, talent.ai_summaries, talent.ai_reports to platform_gateway;
grant select, insert on talent.ai_calls to platform_gateway;
grant usage on sequence talent.ai_calls_id_seq to platform_gateway;

drop policy if exists ai_consent_gateway on talent.ai_consent;
create policy ai_consent_gateway on talent.ai_consent
  for all to platform_gateway using (true) with check (true);
drop policy if exists ai_summaries_gateway on talent.ai_summaries;
create policy ai_summaries_gateway on talent.ai_summaries
  for all to platform_gateway using (true) with check (true);
drop policy if exists ai_calls_gateway on talent.ai_calls;
create policy ai_calls_gateway on talent.ai_calls
  for all to platform_gateway using (true) with check (true);
drop policy if exists ai_reports_gateway on talent.ai_reports;
create policy ai_reports_gateway on talent.ai_reports
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): all four should be true.
select
  to_regclass('talent.ai_consent') is not null as has_consent,
  to_regclass('talent.ai_summaries') is not null as has_summaries,
  to_regclass('talent.ai_calls') is not null as has_calls,
  to_regclass('talent.ai_reports') is not null as has_reports;
