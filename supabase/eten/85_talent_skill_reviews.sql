-- ============================================================================
-- ETEN - 85 - ETEN Talent: skill reviews and confirmed levels (18 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 83 and 84. Idempotent (safe to re-run).
--
-- A member asks for one of their skills to be confirmed at a level, by an
-- evidence review (portfolio items) or a formal assessment (the assessor
-- runs a practical task or technical interview). Operations staff assign an
-- ETEN Talent assessor; only that assessor sees the request. The assessor
-- scores it against a versioned rubric and decides: confirmed (at a level),
-- not yet, or more evidence needed, always with written feedback.
-- (PRD SKILL-004 to SKILL-006, SKILL-009, PORT-006, PORT-007.)
--
-- A confirmed level is stored in talent.skill_validations, apart from the
-- member own rating (member_skills.declared_level), which never changes here.
-- Labels: method evidence -> Evidence-validated; assessment -> Assessed.
--
--   talent.skill_review_requests   one request and its outcome
--   talent.skill_review_evidence   the portfolio items attached to it
--   talent.skill_validations       confirmed levels, newest per skill counts
--
-- Rows are never deleted by the gateway; validations are append-only.
-- No ETEN table, view or policy is changed.
--
-- Rollback:
--   drop table if exists talent.skill_validations;
--   drop table if exists talent.skill_review_evidence;
--   drop table if exists talent.skill_review_requests;
-- ============================================================================

do $$
begin
  if to_regclass('talent.portfolio_items') is null then
    raise exception 'talent.portfolio_items not found: run file 83 first';
  end if;
  if to_regclass('talent.assessors') is null then
    raise exception 'talent.assessors not found: run file 84 first';
  end if;
end $$;

create table if not exists talent.skill_review_requests (
  id              uuid primary key default gen_random_uuid(),
  member_id       uuid not null references public.members (id) on delete cascade,
  skill_id        uuid not null references public.skills (id) on delete cascade,
  method          text not null check (method in ('evidence', 'assessment')),
  requested_level smallint not null check (requested_level between 1 and 4),
  statement       text not null check (char_length(statement) between 20 and 1500),
  status          text not null default 'submitted'
                  check (status in ('submitted', 'assigned', 'more_evidence', 'confirmed', 'not_yet', 'withdrawn')),
  assessor_id     uuid references public.members (id) on delete set null,
  assigned_by     uuid references public.members (id) on delete set null,
  assigned_at     timestamptz,
  outcome_level   smallint check (outcome_level between 1 and 4),
  feedback        text check (char_length(feedback) <= 3000),
  rubric_version  text,
  rubric_scores   jsonb,
  decided_at      timestamptz,
  client_key      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- One open request per member and skill.
create unique index if not exists skill_review_requests_open_idx
  on talent.skill_review_requests (member_id, skill_id)
  where status in ('submitted', 'assigned', 'more_evidence');
create unique index if not exists skill_review_requests_client_key_idx
  on talent.skill_review_requests (member_id, client_key);
create index if not exists skill_review_requests_status_idx
  on talent.skill_review_requests (status, created_at);
create index if not exists skill_review_requests_assessor_idx
  on talent.skill_review_requests (assessor_id, status);

create table if not exists talent.skill_review_evidence (
  request_id uuid not null references talent.skill_review_requests (id) on delete cascade,
  item_id    uuid not null references talent.portfolio_items (id) on delete cascade,
  primary key (request_id, item_id)
);

create table if not exists talent.skill_validations (
  id             bigint generated always as identity primary key,
  member_id      uuid not null references public.members (id) on delete cascade,
  skill_id       uuid not null references public.skills (id) on delete cascade,
  level          smallint not null check (level between 1 and 4),
  method         text not null check (method in ('evidence', 'assessment')),
  request_id     uuid references talent.skill_review_requests (id) on delete set null,
  assessor_id    uuid references public.members (id) on delete set null,
  rubric_version text not null,
  validated_at   timestamptz not null default now()
);
create index if not exists skill_validations_member_idx
  on talent.skill_validations (member_id, skill_id, validated_at desc);

alter table talent.skill_review_requests enable row level security;
alter table talent.skill_review_evidence enable row level security;
alter table talent.skill_validations enable row level security;
revoke all on talent.skill_review_requests from public, anon, authenticated;
revoke all on talent.skill_review_evidence from public, anon, authenticated;
revoke all on talent.skill_validations from public, anon, authenticated;

grant select, insert, update on talent.skill_review_requests to platform_gateway;
grant select, insert, delete on talent.skill_review_evidence to platform_gateway;
grant select, insert on talent.skill_validations to platform_gateway;

drop policy if exists skill_review_requests_gateway on talent.skill_review_requests;
create policy skill_review_requests_gateway on talent.skill_review_requests
  for all to platform_gateway using (true) with check (true);
drop policy if exists skill_review_evidence_gateway on talent.skill_review_evidence;
create policy skill_review_evidence_gateway on talent.skill_review_evidence
  for all to platform_gateway using (true) with check (true);
drop policy if exists skill_validations_gateway_read on talent.skill_validations;
create policy skill_validations_gateway_read on talent.skill_validations
  for select to platform_gateway using (true);
drop policy if exists skill_validations_gateway_insert on talent.skill_validations;
create policy skill_validations_gateway_insert on talent.skill_validations
  for insert to platform_gateway with check (true);

-- ---------------------------------------------------------------------------
-- Check (the SQL editor shows this result)
-- ---------------------------------------------------------------------------
select
  has_table_privilege('platform_gateway', 'talent.skill_review_requests', 'insert') as gateway_can_request,
  has_table_privilege('platform_gateway', 'talent.skill_validations', 'update') as gateway_can_change_validations,
  (select count(*) from talent.assessors where active) as active_assessors;
