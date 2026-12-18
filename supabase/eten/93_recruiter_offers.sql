-- ============================================================================
-- 93  Expervia Recruiter: offers (Phase 6 step 2, hiring decisions)
-- ----------------------------------------------------------------------------
-- Run AFTER 92. Idempotent (safe to re-run).
--
--   talent.offers  one offer to one candidate: start date, expiry, optional
--                  salary, and the job-related reason for the decision.
--                  The candidate accepts or declines in ETEN Talent, or the
--                  employer records the reply they received. A candidate
--                  becomes Hired only when an offer is accepted.
--                  At most one open (extended) offer per application.
-- Other decisions (final review, rejection) stay in talent.application_events.
-- No ETEN table, view or policy is changed.
--
-- Rollback:
--   drop table if exists talent.offers;
-- ============================================================================

begin;

create table if not exists talent.offers (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references talent.applications (id) on delete cascade,
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  start_date      date not null,
  expires_on      date not null,
  salary_amount   numeric(14, 2) check (salary_amount is null or salary_amount > 0),
  salary_currency text check (salary_currency is null or salary_currency in ('NGN', 'USD')),
  salary_period   text check (salary_period is null or salary_period in ('month', 'year')),
  rationale       text not null check (char_length(rationale) between 15 and 1000),
  status          text not null default 'extended' check (status in ('extended', 'accepted', 'declined', 'withdrawn')),
  extended_by     uuid references public.members (id) on delete set null,
  extended_at     timestamptz not null default now(),
  responded_at    timestamptz,
  responded_via   text check (responded_via is null or responded_via in ('candidate', 'employer')),
  response_note   text check (response_note is null or char_length(response_note) <= 500),
  check ((salary_amount is null) = (salary_currency is null) and (salary_amount is null) = (salary_period is null))
);
create unique index if not exists offers_one_open_idx on talent.offers (application_id) where status = 'extended';
create index if not exists offers_org_idx on talent.offers (organisation_id, extended_at desc);

alter table talent.offers enable row level security;
revoke all on talent.offers from public, anon, authenticated;
grant select, insert, update on talent.offers to platform_gateway;
drop policy if exists offers_gateway on talent.offers;
create policy offers_gateway on talent.offers
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): both should be true.
select
  to_regclass('talent.offers') is not null as has_offers,
  has_table_privilege('platform_gateway', 'talent.offers', 'update') as gateway_can_answer;
