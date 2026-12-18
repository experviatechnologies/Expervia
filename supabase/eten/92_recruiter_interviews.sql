-- ============================================================================
-- 92  Expervia Recruiter: interviews, panels and scorecards (Phase 6 step 1)
-- ----------------------------------------------------------------------------
-- Run AFTER 91. Idempotent (safe to re-run).
--
--   talent.interviews            one interview for one application: time, length,
--                                format, place, status, cancel reason
--   talent.interview_panel       who interviews (active seats of the organisation)
--   talent.interview_scorecards  one structured scorecard per panel member:
--                                every required skill rated 1 to 4, a
--                                recommendation and a job-related note.
--                                Employer-internal: never sent to the candidate.
-- No ETEN table, view or policy is changed.
--
-- Rollback:
--   drop table if exists talent.interview_scorecards;
--   drop table if exists talent.interview_panel;
--   drop table if exists talent.interviews;
-- ============================================================================

begin;

create table if not exists talent.interviews (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references talent.applications (id) on delete cascade,
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  scheduled_at    timestamptz not null,
  duration_mins   int not null default 45 check (duration_mins in (30, 45, 60, 90)),
  format          text not null check (format in ('video', 'onsite', 'phone')),
  location        text check (location is null or char_length(location) <= 300),
  status          text not null default 'scheduled' check (status in ('scheduled', 'completed', 'cancelled')),
  cancel_reason   text check (cancel_reason is null or cancel_reason in
                    ('candidate_rearrange', 'panel_unavailable', 'candidate_withdrew', 'vacancy_on_hold')),
  created_by      uuid references public.members (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists interviews_org_time_idx on talent.interviews (organisation_id, scheduled_at);
create index if not exists interviews_application_idx on talent.interviews (application_id);

create table if not exists talent.interview_panel (
  interview_id uuid not null references talent.interviews (id) on delete cascade,
  member_id    uuid not null references public.members (id) on delete cascade,
  primary key (interview_id, member_id)
);
create index if not exists interview_panel_member_idx on talent.interview_panel (member_id);

create table if not exists talent.interview_scorecards (
  id             bigserial primary key,
  interview_id   uuid not null references talent.interviews (id) on delete cascade,
  interviewer_id uuid not null references public.members (id) on delete cascade,
  -- [{"skillId": uuid, "rating": 1..4}], checked by the gateway against the vacancy skills.
  ratings        jsonb not null check (jsonb_typeof(ratings) = 'array' and jsonb_array_length(ratings) <= 20),
  recommendation text not null check (recommendation in ('strong_yes', 'yes', 'no', 'strong_no')),
  notes          text not null check (char_length(notes) between 10 and 2000),
  submitted_at   timestamptz not null default now(),
  unique (interview_id, interviewer_id)
);

alter table talent.interviews enable row level security;
alter table talent.interview_panel enable row level security;
alter table talent.interview_scorecards enable row level security;
revoke all on talent.interviews, talent.interview_panel, talent.interview_scorecards from public, anon, authenticated;
grant select, insert, update on talent.interviews to platform_gateway;
grant select, insert, delete on talent.interview_panel to platform_gateway;
grant select, insert, update on talent.interview_scorecards to platform_gateway;
grant usage on sequence talent.interview_scorecards_id_seq to platform_gateway;

drop policy if exists interviews_gateway on talent.interviews;
create policy interviews_gateway on talent.interviews
  for all to platform_gateway using (true) with check (true);
drop policy if exists interview_panel_gateway on talent.interview_panel;
create policy interview_panel_gateway on talent.interview_panel
  for all to platform_gateway using (true) with check (true);
drop policy if exists interview_scorecards_gateway on talent.interview_scorecards;
create policy interview_scorecards_gateway on talent.interview_scorecards
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): all three should be true.
select
  to_regclass('talent.interviews') is not null as has_interviews,
  to_regclass('talent.interview_scorecards') is not null as has_scorecards,
  has_table_privilege('platform_gateway', 'talent.interview_panel', 'insert') as gateway_can_plan;
