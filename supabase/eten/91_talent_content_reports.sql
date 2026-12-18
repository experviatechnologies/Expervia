-- ============================================================================
-- 91  ETEN Talent: reporting and removal of portfolio content (PRD PORT-009)
-- ----------------------------------------------------------------------------
-- Run AFTER 90. Idempotent (safe to re-run).
--
--   1. talent.portfolio_items.moderation: ok, or removed by Expervia staff.
--      A removed item is hidden from assessors and employers, its files cannot
--      be downloaded by anyone but the member, and it cannot be used as
--      evidence. The member sees the note staff wrote. Staff can restore it.
--   2. talent.content_reports: a report about one portfolio item, by someone
--      who could see it (an assessor, an employer, staff). Staff dismiss it
--      or remove the item. One open report per person per item.
-- No ETEN table, view or policy is changed.
--
-- Rollback:
--   drop table if exists talent.content_reports;
--   alter table talent.portfolio_items drop column if exists moderation_note;
--   alter table talent.portfolio_items drop column if exists moderated_by;
--   alter table talent.portfolio_items drop column if exists moderated_at;
--   alter table talent.portfolio_items drop column if exists moderation;
-- ============================================================================

begin;

alter table talent.portfolio_items
  add column if not exists moderation text not null default 'ok'
  constraint portfolio_items_moderation_check check (moderation in ('ok', 'removed'));
alter table talent.portfolio_items add column if not exists moderated_at timestamptz;
alter table talent.portfolio_items
  add column if not exists moderated_by uuid references public.members (id) on delete set null;
alter table talent.portfolio_items
  add column if not exists moderation_note text
  constraint portfolio_items_moderation_note_check check (moderation_note is null or char_length(moderation_note) <= 500);

create table if not exists talent.content_reports (
  id              uuid primary key default gen_random_uuid(),
  item_id         uuid not null references talent.portfolio_items (id) on delete cascade,
  reporter_id     uuid references public.members (id) on delete set null,
  reporter_kind   text not null check (reporter_kind in ('assessor', 'employer', 'staff')),
  organisation_id uuid references talent.organisations (id) on delete set null,
  reason          text not null check (reason in ('inappropriate', 'infringing', 'false_claim', 'personal_data', 'other')),
  details         text check (details is null or char_length(details) <= 1000),
  status          text not null default 'open' check (status in ('open', 'dismissed', 'removed')),
  decided_by      uuid references public.members (id) on delete set null,
  decision_note   text check (decision_note is null or char_length(decision_note) <= 500),
  decided_at      timestamptz,
  created_at      timestamptz not null default now()
);
create unique index if not exists content_reports_one_open_idx
  on talent.content_reports (item_id, reporter_id) where status = 'open';
create index if not exists content_reports_status_idx on talent.content_reports (status, created_at);

alter table talent.content_reports enable row level security;
revoke all on talent.content_reports from public, anon, authenticated;
grant select, insert, update on talent.content_reports to platform_gateway;
drop policy if exists content_reports_gateway on talent.content_reports;
create policy content_reports_gateway on talent.content_reports
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): all three should be true.
select
  exists (select 1 from information_schema.columns
           where table_schema = 'talent' and table_name = 'portfolio_items' and column_name = 'moderation') as has_moderation,
  to_regclass('talent.content_reports') is not null as has_reports,
  has_table_privilege('platform_gateway', 'talent.content_reports', 'insert') as gateway_can_report;
