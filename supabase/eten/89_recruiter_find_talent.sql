-- ============================================================================
-- 89  Expervia Recruiter: find talent and invitations
-- ----------------------------------------------------------------------------
-- Run AFTER 88. Idempotent (safe to re-run).
--
-- Two small additions to tables created in 87:
--   1. talent.profile_views.kind: search (the member was shown in an
--      employer's search results) or profile (the employer opened the
--      member's profile). The blueprint logs both and shows them to the
--      member. Existing rows count as profile views.
--   2. talent.invitations.shared_email and shared_phone: the contact details
--      a member agreed to share by accepting an invitation, saved at that
--      moment. Employers never see contact details any other way.
-- No ETEN table, view or policy is changed. Grants from 87 already cover the
-- new columns.
--
-- Rollback:
--   alter table talent.invitations drop column if exists shared_phone;
--   alter table talent.invitations drop column if exists shared_email;
--   drop index if exists talent.profile_views_org_kind_idx;
--   alter table talent.profile_views drop column if exists kind;
-- ============================================================================

begin;

alter table talent.profile_views
  add column if not exists kind text not null default 'profile'
  constraint profile_views_kind_check check (kind in ('search', 'profile'));

create index if not exists profile_views_org_kind_idx
  on talent.profile_views (organisation_id, kind, viewed_at desc);

alter table talent.invitations
  add column if not exists shared_email text
  constraint invitations_shared_email_check check (shared_email is null or char_length(shared_email) <= 200);

alter table talent.invitations
  add column if not exists shared_phone text
  constraint invitations_shared_phone_check check (shared_phone is null or shared_phone ~ '^\+[0-9]{8,15}$');

commit;

-- Check (the SQL editor shows this result): all three should be true.
select
  exists (select 1 from information_schema.columns
           where table_schema = 'talent' and table_name = 'profile_views' and column_name = 'kind') as has_view_kind,
  exists (select 1 from information_schema.columns
           where table_schema = 'talent' and table_name = 'invitations' and column_name = 'shared_email') as has_shared_email,
  exists (select 1 from information_schema.columns
           where table_schema = 'talent' and table_name = 'invitations' and column_name = 'shared_phone') as has_shared_phone;
