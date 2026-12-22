-- ============================================================================
-- 105  ETEN Talent: nightly totals for Platform analytics (22 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 104. Idempotent (safe to re-run).
--
-- Platform analytics (ETEN operations staff, inside ETEN Talent) shows
-- sign-ups, skill verifications and hires across ETEN Talent and Expervia
-- Recruiter, by month and by country. The gateway rebuilds these totals once
-- a night from its own tables and the api views, so the page never runs
-- heavy queries while someone waits.
--
--   talent.platform_monthly   one count per month, country and measure.
--                             Counts only: no member, employer or vacancy id.
--
-- Country comes from the free-text location members and employers give
-- (ETEN has no country field), grouped as Nigeria, Ghana, Kenya, South
-- Africa, United Kingdom, other countries, or not stated.
-- No ETEN table, view or policy changes.
--
-- Rollback:
--   drop table if exists talent.platform_monthly;
-- ============================================================================

begin;

create table if not exists talent.platform_monthly (
  month        date not null check (extract(day from month) = 1),
  market       text not null check (market in ('ng', 'gh', 'ke', 'za', 'gb', 'other', 'unknown')),
  metric       text not null check (char_length(metric) between 2 and 40),
  value        integer not null check (value >= 0),
  generated_at timestamptz not null default now(),
  primary key (month, market, metric)
);

alter table talent.platform_monthly enable row level security;
revoke all on talent.platform_monthly from public, anon, authenticated;
grant select, insert, update, delete on talent.platform_monthly to platform_gateway;

drop policy if exists platform_monthly_gateway on talent.platform_monthly;
create policy platform_monthly_gateway on talent.platform_monthly
  for all to platform_gateway using (true) with check (true);

commit;

-- Check: one true value.
select to_regclass('talent.platform_monthly') is not null as has_platform_monthly;
