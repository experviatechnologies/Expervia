-- ============================================================================
-- ETEN - 87 - Expervia Recruiter: organisations, vacancies, hiring (18 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 86. Idempotent (safe to re-run).
--
-- Everything the Recruiter MVP stores, in one file so it is run once:
--
--   talent.organisations          an employer; Expervia operations verify it
--   talent.organisation_members   seats: admin, recruiter, hiring manager, interviewer
--   talent.organisation_invites   a seat offered to a work email, taken up on sign-in
--   talent.vacancies              a job, draft until published (verified organisations only)
--   talent.vacancy_skills         required and preferred skills with the expected level
--   talent.invitations            an employer invites a member to apply (one per vacancy)
--   talent.applications           a member applies; the pipeline stage lives here
--   talent.application_events     every stage change (append-only)
--   talent.profile_views          every employer view of a member (append-only, shown to the member)
--   talent.service_requests       requests for Expervia recruitment services
--
-- Hiring managers stay ETEN members (owner decision): a seat is a row here, the
-- ETEN sign-up trigger is not changed. Talent owns opportunities and
-- applications (P-D2). Organisation scope is checked by the gateway on every
-- query. No ETEN table, view or policy is changed.
--
-- Rollback (removes all Recruiter data):
--   drop table if exists talent.service_requests, talent.profile_views,
--     talent.application_events, talent.applications, talent.invitations,
--     talent.vacancy_skills, talent.vacancies, talent.organisation_invites,
--     talent.organisation_members, talent.organisations;
-- ============================================================================

do $$
begin
  if to_regclass('talent.audit_log') is null then
    raise exception 'talent.audit_log not found: run file 78 first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Organisations and seats
-- ---------------------------------------------------------------------------
create table if not exists talent.organisations (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 2 and 120),
  industry       text not null check (char_length(industry) between 2 and 60),
  size_band      text not null check (size_band in ('1-10', '11-50', '51-200', '201-1000', '1000+')),
  location       text not null check (char_length(location) between 2 and 80),
  website        text check (website is null or (char_length(website) <= 200 and website ~ '^https://')),
  about          text check (about is null or char_length(about) <= 600),
  contact_email  text not null check (char_length(contact_email) <= 200 and contact_email ~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$'),
  contact_phone  text check (contact_phone is null or contact_phone ~ '^\+[0-9]{8,15}$'),
  verification   text not null default 'pending'
                 check (verification in ('pending', 'verified', 'rejected', 'suspended')),
  verification_note text check (verification_note is null or char_length(verification_note) <= 500),
  verified_by    uuid references public.members (id) on delete set null,
  verified_at    timestamptz,
  created_by     uuid references public.members (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index if not exists organisations_name_key on talent.organisations (lower(name));
create index if not exists organisations_verification_idx on talent.organisations (verification, created_at);

create table if not exists talent.organisation_members (
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  member_id       uuid not null references public.members (id) on delete cascade,
  role            text not null check (role in ('admin', 'recruiter', 'hiring_manager', 'interviewer')),
  job_title       text check (job_title is null or char_length(job_title) <= 80),
  active          boolean not null default true,
  added_by        uuid references public.members (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (organisation_id, member_id)
);
create index if not exists organisation_members_member_idx on talent.organisation_members (member_id) where active;

create table if not exists talent.organisation_invites (
  id              uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  email           text not null check (char_length(email) <= 200 and email = lower(email)),
  role            text not null check (role in ('admin', 'recruiter', 'hiring_manager', 'interviewer')),
  invited_by      uuid references public.members (id) on delete set null,
  status          text not null default 'open' check (status in ('open', 'accepted', 'revoked')),
  accepted_by     uuid references public.members (id) on delete set null,
  created_at      timestamptz not null default now(),
  responded_at    timestamptz
);
create unique index if not exists organisation_invites_open_key
  on talent.organisation_invites (organisation_id, email) where status = 'open';
create index if not exists organisation_invites_email_idx on talent.organisation_invites (email) where status = 'open';

-- ---------------------------------------------------------------------------
-- 2. Vacancies
-- ---------------------------------------------------------------------------
create table if not exists talent.vacancies (
  id               uuid primary key default gen_random_uuid(),
  organisation_id  uuid not null references talent.organisations (id) on delete cascade,
  title            text not null check (char_length(title) between 3 and 120),
  summary          text not null check (char_length(summary) between 20 and 600),
  responsibilities text[] not null default '{}' check (cardinality(responsibilities) <= 12),
  experience       text check (experience is null or char_length(experience) <= 600),
  location         text not null check (char_length(location) between 2 and 80),
  arrangement      text not null check (arrangement in ('onsite', 'hybrid', 'remote')),
  employment_type  text not null check (employment_type in ('full_time', 'part_time', 'contract', 'internship')),
  salary_min       integer check (salary_min is null or salary_min > 0),
  salary_max       integer check (salary_max is null or salary_max > 0),
  salary_currency  text check (salary_currency is null or salary_currency in ('NGN', 'USD')),
  salary_period    text check (salary_period is null or salary_period in ('month', 'year')),
  career_role_id   uuid,
  status           text not null default 'draft' check (status in ('draft', 'published', 'paused', 'closed')),
  closes_on        date,
  published_at     timestamptz,
  client_key       uuid,
  created_by       uuid references public.members (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint vacancies_salary_check check (
    (salary_min is null and salary_max is null and salary_currency is null and salary_period is null)
    or (salary_min is not null and salary_max is not null and salary_max >= salary_min
        and salary_currency is not null and salary_period is not null)
  )
);
create unique index if not exists vacancies_client_key on talent.vacancies (organisation_id, client_key)
  where client_key is not null;
create index if not exists vacancies_org_idx on talent.vacancies (organisation_id, status, updated_at desc);
create index if not exists vacancies_public_idx on talent.vacancies (published_at desc) where status = 'published';

create table if not exists talent.vacancy_skills (
  vacancy_id   uuid not null references talent.vacancies (id) on delete cascade,
  skill_id     uuid not null references public.skills (id) on delete cascade,
  target_level smallint not null check (target_level between 1 and 4),
  required     boolean not null default true,
  primary key (vacancy_id, skill_id)
);
create index if not exists vacancy_skills_skill_idx on talent.vacancy_skills (skill_id);

-- ---------------------------------------------------------------------------
-- 3. Invitations, applications, pipeline
-- ---------------------------------------------------------------------------
create table if not exists talent.invitations (
  id              uuid primary key default gen_random_uuid(),
  vacancy_id      uuid not null references talent.vacancies (id) on delete cascade,
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  member_id       uuid not null references public.members (id) on delete cascade,
  invited_by      uuid references public.members (id) on delete set null,
  message         text check (message is null or char_length(message) <= 1000),
  status          text not null default 'sent' check (status in ('sent', 'accepted', 'declined', 'withdrawn')),
  created_at      timestamptz not null default now(),
  responded_at    timestamptz,
  unique (vacancy_id, member_id)
);
create index if not exists invitations_member_idx on talent.invitations (member_id, created_at desc);
create index if not exists invitations_org_idx on talent.invitations (organisation_id, created_at desc);

create table if not exists talent.applications (
  id              uuid primary key default gen_random_uuid(),
  vacancy_id      uuid not null references talent.vacancies (id) on delete cascade,
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  member_id       uuid not null references public.members (id) on delete cascade,
  source          text not null check (source in ('job_page', 'invitation', 'talent', 'academy', 'consultant')),
  stage           text not null default 'new' check (stage in (
                    'new', 'screening', 'shortlisted', 'assessment', 'interview', 'offer',
                    'hired', 'rejected', 'withdrawn')),
  cover_note      text check (cover_note is null or char_length(cover_note) <= 2000),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (vacancy_id, member_id)
);
create index if not exists applications_member_idx on talent.applications (member_id, created_at desc);
create index if not exists applications_vacancy_idx on talent.applications (vacancy_id, stage);

create table if not exists talent.application_events (
  id             bigserial primary key,
  application_id uuid not null references talent.applications (id) on delete cascade,
  from_stage     text,
  to_stage       text not null,
  actor_id       uuid references public.members (id) on delete set null,
  reason         text check (reason is null or char_length(reason) <= 500),
  at             timestamptz not null default now()
);
create index if not exists application_events_app_idx on talent.application_events (application_id, at);

-- ---------------------------------------------------------------------------
-- 4. Employer views (shown to the member) and service requests
-- ---------------------------------------------------------------------------
create table if not exists talent.profile_views (
  id              bigserial primary key,
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  viewer_id       uuid references public.members (id) on delete set null,
  member_id       uuid not null references public.members (id) on delete cascade,
  vacancy_id      uuid references talent.vacancies (id) on delete set null,
  viewed_at       timestamptz not null default now()
);
create index if not exists profile_views_member_idx on talent.profile_views (member_id, viewed_at desc);
create index if not exists profile_views_org_idx on talent.profile_views (organisation_id, viewed_at desc);

create table if not exists talent.service_requests (
  id                uuid primary key default gen_random_uuid(),
  member_id         uuid references public.members (id) on delete set null,
  organisation_name text not null check (char_length(organisation_name) between 2 and 120),
  contact_name      text not null check (char_length(contact_name) between 2 and 120),
  contact_email     text not null check (char_length(contact_email) <= 200),
  contact_phone     text check (contact_phone is null or contact_phone ~ '^\+[0-9]{8,15}$'),
  roles             text not null check (char_length(roles) between 3 and 600),
  hires             integer not null check (hires between 1 and 500),
  location          text not null check (char_length(location) between 2 and 80),
  timeline          text not null check (timeline in ('1_month', '2_months', '3_months', 'flexible')),
  scope             text not null check (scope in ('full', 'sourcing_only', 'screening_and_assessment')),
  status            text not null default 'new' check (status in ('new', 'contacted', 'proposal', 'won', 'closed')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists service_requests_status_idx on talent.service_requests (status, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Access: server only, through the gateway role
-- ---------------------------------------------------------------------------
alter table talent.organisations        enable row level security;
alter table talent.organisation_members enable row level security;
alter table talent.organisation_invites enable row level security;
alter table talent.vacancies            enable row level security;
alter table talent.vacancy_skills       enable row level security;
alter table talent.invitations          enable row level security;
alter table talent.applications         enable row level security;
alter table talent.application_events   enable row level security;
alter table talent.profile_views        enable row level security;
alter table talent.service_requests     enable row level security;

revoke all on
  talent.organisations, talent.organisation_members, talent.organisation_invites,
  talent.vacancies, talent.vacancy_skills, talent.invitations, talent.applications,
  talent.application_events, talent.profile_views, talent.service_requests
from public, anon, authenticated;

grant select, insert, update on
  talent.organisations, talent.organisation_members, talent.organisation_invites,
  talent.vacancies, talent.invitations, talent.applications, talent.service_requests
to platform_gateway;
grant select, insert, delete on talent.vacancy_skills to platform_gateway;
-- History is append-only for the gateway.
grant select, insert on talent.application_events, talent.profile_views to platform_gateway;
grant usage on sequence talent.application_events_id_seq, talent.profile_views_id_seq to platform_gateway;

drop policy if exists organisations_gateway on talent.organisations;
create policy organisations_gateway on talent.organisations for all to platform_gateway using (true) with check (true);
drop policy if exists organisation_members_gateway on talent.organisation_members;
create policy organisation_members_gateway on talent.organisation_members for all to platform_gateway using (true) with check (true);
drop policy if exists organisation_invites_gateway on talent.organisation_invites;
create policy organisation_invites_gateway on talent.organisation_invites for all to platform_gateway using (true) with check (true);
drop policy if exists vacancies_gateway on talent.vacancies;
create policy vacancies_gateway on talent.vacancies for all to platform_gateway using (true) with check (true);
drop policy if exists vacancy_skills_gateway on talent.vacancy_skills;
create policy vacancy_skills_gateway on talent.vacancy_skills for all to platform_gateway using (true) with check (true);
drop policy if exists invitations_gateway on talent.invitations;
create policy invitations_gateway on talent.invitations for all to platform_gateway using (true) with check (true);
drop policy if exists applications_gateway on talent.applications;
create policy applications_gateway on talent.applications for all to platform_gateway using (true) with check (true);
drop policy if exists application_events_gateway on talent.application_events;
create policy application_events_gateway on talent.application_events for all to platform_gateway using (true) with check (true);
drop policy if exists profile_views_gateway on talent.profile_views;
create policy profile_views_gateway on talent.profile_views for all to platform_gateway using (true) with check (true);
drop policy if exists service_requests_gateway on talent.service_requests;
create policy service_requests_gateway on talent.service_requests for all to platform_gateway using (true) with check (true);

-- ---------------------------------------------------------------------------
-- Check (the SQL editor shows this result)
-- ---------------------------------------------------------------------------
select
  (select count(*) from information_schema.tables
    where table_schema = 'talent'
      and table_name in ('organisations', 'organisation_members', 'organisation_invites', 'vacancies',
                         'vacancy_skills', 'invitations', 'applications', 'application_events',
                         'profile_views', 'service_requests')) as recruiter_tables,
  has_table_privilege('platform_gateway', 'talent.vacancies', 'insert') as gateway_can_add_vacancies,
  has_table_privilege('platform_gateway', 'talent.application_events', 'update') as gateway_can_rewrite_history,
  has_table_privilege('anon', 'talent.organisations', 'select') as public_can_read;
