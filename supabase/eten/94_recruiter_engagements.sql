-- ============================================================================
-- 94  Expervia Recruiter: consultants, engagements and shortlists
--     (Phase 6 step 4, the consultant workspace)
-- ----------------------------------------------------------------------------
-- Run AFTER 93. Idempotent (safe to re-run).
--
--   talent.consultants           Expervia recruitment consultants, appointed
--                                by operations staff. Kept, marked inactive,
--                                when removed.
--   talent.engagements           recruitment work for one client, often
--                                started from a service request. One assigned
--                                consultant. client_status records whether the
--                                client administrator approved access: until
--                                then the consultant sees nothing of theirs.
--   talent.engagement_vacancies  the vacancies the client gave access to
--   talent.engagement_shortlist  members suggested for a vacancy. Shared with
--                                the client for 30 days. Visibility is checked
--                                again each time it is read. Removed rows are
--                                kept (removed_at) so placements stay counted.
-- Commercial model is a label only: no prices or payments are stored.
-- No ETEN table, view or policy is changed.
--
-- Rollback:
--   drop table if exists talent.engagement_shortlist,
--     talent.engagement_vacancies, talent.engagements, talent.consultants;
-- ============================================================================

begin;

create table if not exists talent.consultants (
  member_id    uuid primary key references public.members (id) on delete cascade,
  active       boolean not null default true,
  appointed_by uuid references public.members (id) on delete set null,
  appointed_at timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists talent.engagements (
  id                 uuid primary key default gen_random_uuid(),
  service_request_id uuid unique references talent.service_requests (id) on delete set null,
  organisation_id    uuid references talent.organisations (id) on delete set null,
  client_name        text not null check (char_length(client_name) between 2 and 120),
  title              text not null check (char_length(title) between 3 and 160),
  hires              integer not null check (hires between 1 and 500),
  target_date        date,
  commercial_model   text not null default 'to_be_quoted'
                     check (commercial_model in ('to_be_quoted', 'project_fee', 'retainer', 'placement_fee')),
  consultant_id      uuid references public.members (id) on delete set null,
  status             text not null default 'scoping' check (status in (
                       'scoping', 'sourcing', 'screening', 'shortlist_shared',
                       'interviewing', 'offer', 'placed', 'closed')),
  milestones_done    text[] not null default '{}' check (milestones_done <@ array[
                       'terms', 'sourcing', 'screening', 'shortlist', 'interviews', 'placement']::text[]),
  client_status      text not null default 'waiting' check (client_status in ('waiting', 'approved', 'declined', 'ended')),
  client_decided_by  uuid references public.members (id) on delete set null,
  client_decided_at  timestamptz,
  created_by         uuid references public.members (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists engagements_consultant_idx on talent.engagements (consultant_id, updated_at desc);
create index if not exists engagements_org_idx on talent.engagements (organisation_id, created_at desc);

create table if not exists talent.engagement_vacancies (
  engagement_id uuid not null references talent.engagements (id) on delete cascade,
  vacancy_id    uuid not null references talent.vacancies (id) on delete cascade,
  primary key (engagement_id, vacancy_id)
);

create table if not exists talent.engagement_shortlist (
  engagement_id uuid not null references talent.engagements (id) on delete cascade,
  vacancy_id    uuid not null references talent.vacancies (id) on delete cascade,
  member_id     uuid not null references public.members (id) on delete cascade,
  note          text check (note is null or char_length(note) <= 500),
  added_by      uuid references public.members (id) on delete set null,
  added_at      timestamptz not null default now(),
  shared_at     timestamptz,
  expires_at    timestamptz,
  removed_at    timestamptz,
  primary key (engagement_id, vacancy_id, member_id),
  check ((shared_at is null) = (expires_at is null))
);

alter table talent.consultants          enable row level security;
alter table talent.engagements          enable row level security;
alter table talent.engagement_vacancies enable row level security;
alter table talent.engagement_shortlist enable row level security;

revoke all on talent.consultants, talent.engagements, talent.engagement_vacancies, talent.engagement_shortlist
  from public, anon, authenticated;
grant select, insert, update on talent.consultants, talent.engagements, talent.engagement_shortlist to platform_gateway;
grant select, insert, delete on talent.engagement_vacancies to platform_gateway;

drop policy if exists consultants_gateway on talent.consultants;
create policy consultants_gateway on talent.consultants
  for all to platform_gateway using (true) with check (true);
drop policy if exists engagements_gateway on talent.engagements;
create policy engagements_gateway on talent.engagements
  for all to platform_gateway using (true) with check (true);
drop policy if exists engagement_vacancies_gateway on talent.engagement_vacancies;
create policy engagement_vacancies_gateway on talent.engagement_vacancies
  for all to platform_gateway using (true) with check (true);
drop policy if exists engagement_shortlist_gateway on talent.engagement_shortlist;
create policy engagement_shortlist_gateway on talent.engagement_shortlist
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): all three should be true.
select
  to_regclass('talent.engagements') is not null as has_engagements,
  to_regclass('talent.engagement_shortlist') is not null as has_shortlist,
  has_table_privilege('platform_gateway', 'talent.engagements', 'update') as gateway_can_update;
