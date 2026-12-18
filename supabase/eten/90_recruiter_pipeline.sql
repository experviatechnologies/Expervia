-- ============================================================================
-- 90  Expervia Recruiter: applications and the hiring pipeline
-- ----------------------------------------------------------------------------
-- Run AFTER 89. Idempotent (safe to re-run).
--
--   1. Two more pipeline stages from the approved design: initial_review and
--      final_review. The stage check on talent.applications is replaced; no
--      existing row changes.
--   2. talent.applications.shared_email, shared_phone and the time they were
--      shared: the contact details a member agreed to share by applying (or by
--      accepting an invitation), saved at that moment.
--   3. talent.application_notes: internal notes by the employer's team.
--      Never shown to the member. Append-only for the gateway.
-- No ETEN table, view or policy is changed.
--
-- Rollback (only while no application uses the two new stages):
--   drop table if exists talent.application_notes;
--   alter table talent.applications drop column if exists shared_at;
--   alter table talent.applications drop column if exists shared_phone;
--   alter table talent.applications drop column if exists shared_email;
--   alter table talent.applications drop constraint if exists applications_stage_check;
--   alter table talent.applications add constraint applications_stage_check check (stage in (
--     'new', 'screening', 'shortlisted', 'assessment', 'interview', 'offer', 'hired', 'rejected', 'withdrawn'));
-- ============================================================================

begin;

alter table talent.applications drop constraint if exists applications_stage_check;
alter table talent.applications add constraint applications_stage_check check (stage in (
  'new', 'initial_review', 'screening', 'shortlisted', 'assessment', 'interview', 'final_review',
  'offer', 'hired', 'rejected', 'withdrawn'));

alter table talent.applications
  add column if not exists shared_email text
  constraint applications_shared_email_check check (shared_email is null or char_length(shared_email) <= 200);
alter table talent.applications
  add column if not exists shared_phone text
  constraint applications_shared_phone_check check (shared_phone is null or shared_phone ~ '^\+[0-9]{8,15}$');
alter table talent.applications add column if not exists shared_at timestamptz;

create table if not exists talent.application_notes (
  id              bigserial primary key,
  application_id  uuid not null references talent.applications (id) on delete cascade,
  organisation_id uuid not null references talent.organisations (id) on delete cascade,
  author_id       uuid references public.members (id) on delete set null,
  body            text not null check (char_length(body) between 1 and 2000),
  created_at      timestamptz not null default now()
);
create index if not exists application_notes_app_idx on talent.application_notes (application_id, created_at);

alter table talent.application_notes enable row level security;
revoke all on talent.application_notes from public, anon, authenticated;
grant select, insert on talent.application_notes to platform_gateway;
grant usage on sequence talent.application_notes_id_seq to platform_gateway;
drop policy if exists application_notes_gateway on talent.application_notes;
create policy application_notes_gateway on talent.application_notes
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): all three should be true.
select
  exists (select 1 from information_schema.columns
           where table_schema = 'talent' and table_name = 'applications' and column_name = 'shared_email') as has_shared_contact,
  to_regclass('talent.application_notes') is not null as has_notes,
  has_table_privilege('platform_gateway', 'talent.application_notes', 'insert') as gateway_can_note;
