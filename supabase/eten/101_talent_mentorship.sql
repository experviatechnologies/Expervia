-- ============================================================================
-- 101  ETEN Talent: Mentorship, step 1 (sharing with mentors)
-- ----------------------------------------------------------------------------
-- Run AFTER 100. Idempotent (safe to re-run).
--
-- ETEN Mentorship stays where it is: requests, circles, bookings, sessions,
-- notes and payments are not touched. Talent reads two summaries of it:
--
--   1. api.mentors: approved ETEN mentors (verified and up, active members).
--      No payment, payout, rating or nomination data.
--   2. api.mentor_relationships: who mentors whom now. An accepted 1:1
--      request, or an active place in a mentor's circle that has not ended.
--      No request messages, decision notes or session notes.
--   3. talent.mentor_sharing: what a member shares with each mentor, one
--      switch per section (development goals, career pathway, skills record).
--      Everything is off until the member switches it on. Sharing counts only
--      while the relationship exists in ETEN.
--
-- No ETEN table, policy or trigger changes.
--
-- Rollback:
--   drop table if exists talent.mentor_sharing;
--   drop view if exists api.mentor_relationships;
--   drop view if exists api.mentors;
-- ============================================================================

begin;

create or replace view api.mentors as
select
  mp.member_id,
  mp.mentor_status::text as mentor_status,
  ca.label               as capability_area,
  mp.capability_pod_id,
  mp.handle,
  mp.verified_at
from public.mentor_profiles mp
join public.members m on m.id = mp.member_id
left join public.capability_areas ca on ca.id = mp.capability_area_id
where mp.mentor_status <> 'candidate'
  and m.status = 'active';

create or replace view api.mentor_relationships as
select r.mentee_id, r.mentor_id, 'one_to_one'::text as kind, null::text as circle_title,
       coalesce(r.decided_at, r.created_at) as since
  from public.mentorship_requests r
  join public.mentor_profiles mp on mp.member_id = r.mentor_id and mp.mentor_status <> 'candidate'
  join public.members me on me.id = r.mentee_id and me.status = 'active'
 where r.status = 'accepted'
union all
select cm.member_id as mentee_id, c.mentor_id, 'circle'::text as kind, c.title as circle_title,
       cm.enrolled_at as since
  from public.circle_memberships cm
  join public.mentorship_circles c on c.id = cm.circle_id
  join public.mentor_profiles mp on mp.member_id = c.mentor_id and mp.mentor_status <> 'candidate'
  join public.members me on me.id = cm.member_id and me.status = 'active'
 where cm.status = 'active'
   and c.status <> 'completed'
   and cm.member_id <> c.mentor_id;

revoke all on api.mentors, api.mentor_relationships from public, anon, authenticated;
grant select on api.mentors, api.mentor_relationships to platform_gateway;

create table if not exists talent.mentor_sharing (
  member_id      uuid not null references public.members (id) on delete cascade,
  mentor_id      uuid not null references public.members (id) on delete cascade,
  goals          boolean not null default false,
  pathway        boolean not null default false,
  skills         boolean not null default false,
  last_viewed_at timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (member_id, mentor_id),
  constraint mentor_sharing_not_self check (member_id <> mentor_id)
);
create index if not exists mentor_sharing_mentor_idx on talent.mentor_sharing (mentor_id);

alter table talent.mentor_sharing enable row level security;
revoke all on talent.mentor_sharing from public, anon, authenticated;
grant select, insert, update on talent.mentor_sharing to platform_gateway;
drop policy if exists mentor_sharing_gateway on talent.mentor_sharing;
create policy mentor_sharing_gateway on talent.mentor_sharing
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): mentors and current relationships in ETEN.
select
  (select count(*) from api.mentors) as mentors,
  (select count(*) from api.mentor_relationships) as relationships,
  to_regclass('talent.mentor_sharing') is not null as has_sharing;
