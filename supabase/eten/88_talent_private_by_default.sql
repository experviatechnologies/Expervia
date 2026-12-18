-- ============================================================================
-- 88  ETEN Talent: members are private by default
-- ----------------------------------------------------------------------------
-- Owner decision, 18 Dec 2026 (replaces P-D8 "visible by default"): a member
-- is hidden from employers until they choose to be visible. Choices a member
-- (or staff) already made are kept. Only the starting state changes:
--   1. members with no setting yet now count as hidden;
--   2. seeded settings (set_by = seed, never chosen by the member) become
--      hidden. The history trigger records each change as set_by = seed;
--   3. a new row defaults to hidden.
-- Safe to run more than once.
--
-- Rollback (back to visible by default, following the ETEN public profile):
--   alter table talent.member_visibility alter column level set default 'visible';
--   re-create talent.member_visibility_effective with
--     case when coalesce(p.profile_public, false) then 'visible' else 'hidden' end
--   in place of 'hidden', and re-run the seed update in 78 section 5 as an
--   update on set_by = seed rows.
-- ============================================================================

begin;

alter table talent.member_visibility alter column level set default 'hidden';

create or replace view talent.member_visibility_effective as
select
  m.id as member_id,
  coalesce(v.level, 'hidden') as level,
  (v.member_id is not null) as is_explicit,
  v.notice_version,
  v.set_at
from public.members m
left join talent.member_visibility v on v.member_id = m.id;

update talent.member_visibility
   set level = 'hidden'
 where set_by = 'seed'
   and level <> 'hidden';

commit;

-- Check (the SQL editor shows this result): seeded members still visible
-- should be 0; members who chose for themselves are counted by level.
select
  (select count(*) from talent.member_visibility where set_by = 'seed' and level <> 'hidden') as seeded_still_visible,
  (select count(*) from talent.member_visibility where set_by <> 'seed' and level = 'hidden') as chose_hidden,
  (select count(*) from talent.member_visibility where set_by <> 'seed' and level <> 'hidden') as chose_visible;
