-- ============================================================================
-- ETEN - 76 - Career & Development: data foundation (TI-1) (15 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 75. Idempotent (safe to re-run). Additive only: no existing
-- column, row or policy is changed except one new policy on member_skills.
--
-- Talent Intelligence PRD (15 Dec 2026), step TI-1. See
-- docs/talent-intelligence/phase-0-mapping.md for the decisions behind this.
--
--   career_domains            career areas (Cloud Engineering, Cybersecurity..)
--   career_domain_pods        which existing Pods belong to an area; used to
--                             suggest Pods and to group the skills picker
--   career_roles              roles inside an area, with seniority, content
--                             owner, version and last-reviewed date
--   career_role_competencies  the skills a role needs and at what level (1-4),
--                             reusing the existing public.skills taxonomy
--   career_role_transitions   "from this role you can move to that role";
--                             several routes allowed, not one ladder
--   member_development_profiles  a member's target role and sharing choice
--   member_career_interests   areas a member is interested in
--   member_skills.declared_level  the member's OWN rating of a skill (1-4).
--                             Self-declared only. Validated levels come from
--                             reviewed evidence in a later step (TI-9) and are
--                             stored separately, never in this column.
--
-- Content is Draft until an admin publishes it (decision D2): members only
-- ever see published areas and roles. The app enforces that.
--
-- Proficiency scale (PRD 6.3.2): 1 Beginner, 2 Intermediate, 3 Advanced,
-- 4 Expert. Seniority of a role: 1 Entry, 2 Mid, 3 Senior, 4 Lead.
--
-- All new tables are server-only (RLS on, no policies, no grants to anon or
-- authenticated), like the referral tables: pages and actions read and write
-- through the server (service_role) after their own checks. Development data
-- is private by default (decision D5).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Career areas
-- ---------------------------------------------------------------------------
create table if not exists public.career_domains (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique
               constraint career_domains_slug_format
               check (slug ~ '^[a-z0-9][a-z0-9-]{1,47}$'),
  name         text not null
               constraint career_domains_name_check
               check (char_length(btrim(name)) between 2 and 80),
  summary      text
               constraint career_domains_summary_check
               check (summary is null or char_length(summary) <= 600),
  status       text not null default 'draft'
               constraint career_domains_status_check
               check (status in ('draft','published','archived')),
  sort         int not null default 0,
  owner_id     uuid references public.members (id) on delete set null,
  reviewed_at  date,
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

drop trigger if exists career_domains_updated_at on public.career_domains;
create trigger career_domains_updated_at
  before update on public.career_domains
  for each row execute function public.set_updated_at();

create table if not exists public.career_domain_pods (
  domain_id uuid not null references public.career_domains (id) on delete cascade,
  pod_id    uuid not null references public.pods (id) on delete cascade,
  primary key (domain_id, pod_id)
);

create index if not exists career_domain_pods_pod_idx
  on public.career_domain_pods (pod_id);

-- ---------------------------------------------------------------------------
-- Roles
-- ---------------------------------------------------------------------------
create table if not exists public.career_roles (
  id                 uuid primary key default gen_random_uuid(),
  domain_id          uuid not null references public.career_domains (id) on delete cascade,
  slug               text not null unique
                     constraint career_roles_slug_format
                     check (slug ~ '^[a-z0-9][a-z0-9-]{1,63}$'),
  title              text not null
                     constraint career_roles_title_check
                     check (char_length(btrim(title)) between 2 and 100),
  summary            text
                     constraint career_roles_summary_check
                     check (summary is null or char_length(summary) <= 1000),
  seniority          smallint not null default 1
                     constraint career_roles_seniority_check
                     check (seniority between 1 and 4),
  responsibilities   text[] not null default '{}',
  entry_expectations text
                     constraint career_roles_entry_check
                     check (entry_expectations is null or char_length(entry_expectations) <= 1000),
  evidence_examples  text[] not null default '{}',
  status             text not null default 'draft'
                     constraint career_roles_status_check
                     check (status in ('draft','published','archived')),
  version            int not null default 1 check (version >= 1),
  sort               int not null default 0,
  owner_id           uuid references public.members (id) on delete set null,
  reviewed_at        date,
  published_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists career_roles_domain_idx
  on public.career_roles (domain_id, seniority, sort);

drop trigger if exists career_roles_updated_at on public.career_roles;
create trigger career_roles_updated_at
  before update on public.career_roles
  for each row execute function public.set_updated_at();

create table if not exists public.career_role_competencies (
  role_id        uuid not null references public.career_roles (id) on delete cascade,
  skill_id       uuid not null references public.skills (id) on delete cascade,
  required_level smallint not null
                 constraint career_role_competencies_level_check
                 check (required_level between 1 and 4),
  importance     text not null default 'required'
                 constraint career_role_competencies_importance_check
                 check (importance in ('required','optional')),
  sort           int not null default 0,
  primary key (role_id, skill_id)
);

create index if not exists career_role_competencies_skill_idx
  on public.career_role_competencies (skill_id);

create table if not exists public.career_role_transitions (
  from_role_id uuid not null references public.career_roles (id) on delete cascade,
  to_role_id   uuid not null references public.career_roles (id) on delete cascade,
  note         text
               constraint career_role_transitions_note_check
               check (note is null or char_length(note) <= 300),
  primary key (from_role_id, to_role_id),
  constraint career_role_transitions_distinct check (from_role_id <> to_role_id)
);

create index if not exists career_role_transitions_to_idx
  on public.career_role_transitions (to_role_id);

-- ---------------------------------------------------------------------------
-- Member development profile
-- ---------------------------------------------------------------------------
create table if not exists public.member_development_profiles (
  member_id          uuid primary key references public.members (id) on delete cascade,
  target_role_id     uuid references public.career_roles (id) on delete set null,
  target_set_at      timestamptz,
  -- The member's explicit choice to let their mentors see their development
  -- profile (used from TI-8). Off by default.
  share_with_mentors boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists member_development_profiles_target_idx
  on public.member_development_profiles (target_role_id)
  where target_role_id is not null;

drop trigger if exists member_development_profiles_updated_at
  on public.member_development_profiles;
create trigger member_development_profiles_updated_at
  before update on public.member_development_profiles
  for each row execute function public.set_updated_at();

create table if not exists public.member_career_interests (
  member_id  uuid not null references public.members (id) on delete cascade,
  domain_id  uuid not null references public.career_domains (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (member_id, domain_id)
);

create index if not exists member_career_interests_domain_idx
  on public.member_career_interests (domain_id);

-- ---------------------------------------------------------------------------
-- Self-declared level on existing member skills
-- ---------------------------------------------------------------------------
alter table public.member_skills
  add column if not exists declared_level smallint,
  add column if not exists updated_at timestamptz;

alter table public.member_skills
  drop constraint if exists member_skills_declared_level_check;
alter table public.member_skills
  add constraint member_skills_declared_level_check
    check (declared_level is null or declared_level between 1 and 4);

drop trigger if exists member_skills_updated_at on public.member_skills;
create trigger member_skills_updated_at
  before update on public.member_skills
  for each row execute function public.set_updated_at();

-- Members already insert and delete their own rows with their session
-- (03_rls.sql). Rating a skill needs update; the member can only touch their
-- own rows, and the only extra column is their own self-declared level.
drop policy if exists member_skills_update_self on public.member_skills;
create policy member_skills_update_self on public.member_skills
  for update to authenticated
  using (member_id = auth.uid())
  with check (member_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Lock the new tables to the server
-- ---------------------------------------------------------------------------
alter table public.career_domains enable row level security;
alter table public.career_domain_pods enable row level security;
alter table public.career_roles enable row level security;
alter table public.career_role_competencies enable row level security;
alter table public.career_role_transitions enable row level security;
alter table public.member_development_profiles enable row level security;
alter table public.member_career_interests enable row level security;

revoke all on public.career_domains from anon, authenticated;
revoke all on public.career_domain_pods from anon, authenticated;
revoke all on public.career_roles from anon, authenticated;
revoke all on public.career_role_competencies from anon, authenticated;
revoke all on public.career_role_transitions from anon, authenticated;
revoke all on public.member_development_profiles from anon, authenticated;
revoke all on public.member_career_interests from anon, authenticated;

-- ============================================================================
-- ROLLBACK (manual, only if this step must be undone; deletes career data):
--
--   drop policy if exists member_skills_update_self on public.member_skills;
--   drop trigger if exists member_skills_updated_at on public.member_skills;
--   alter table public.member_skills
--     drop constraint if exists member_skills_declared_level_check,
--     drop column if exists declared_level,
--     drop column if exists updated_at;
--   drop table if exists public.member_career_interests;
--   drop table if exists public.member_development_profiles;
--   drop table if exists public.career_role_transitions;
--   drop table if exists public.career_role_competencies;
--   drop table if exists public.career_roles;
--   drop table if exists public.career_domain_pods;
--   drop table if exists public.career_domains;
-- ============================================================================
