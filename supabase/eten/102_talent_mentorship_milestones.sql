-- ============================================================================
-- 102  ETEN Talent: Mentorship, step 2 (milestones, feedback, portfolio)
-- ----------------------------------------------------------------------------
-- Run AFTER 101. Idempotent (safe to re-run).
--
--   1. talent.mentor_milestones: development milestones a mentor and mentee
--      agree, written by the mentor, optionally linked to one of the mentee's
--      plan goals. Mentor-led; the mentee sees them on Mentorship and under
--      the goal in their plan.
--   2. talent.mentor_feedback: feedback from the mentor, optionally about a
--      plan goal or a portfolio item the mentee shared. Private to the two of
--      them, unless the mentee chooses to show feedback about a portfolio item
--      on that item.
--   3. talent.portfolio_items.share_with_mentors: the member marks items to
--      share; mentors see them only while the Portfolio section is on.
--   4. talent.mentor_sharing.portfolio: that section switch (off by default).
--   5. talent.plan_actions: a plan step "find a mentor", which completes when
--      the member has a mentor in ETEN.
-- Private ETEN session notes stay in ETEN and are never copied here.
-- No ETEN table, view or policy changes.
--
-- Rollback:
--   drop table if exists talent.mentor_feedback;
--   drop table if exists talent.mentor_milestones;
--   alter table talent.portfolio_items drop column if exists share_with_mentors;
--   alter table talent.mentor_sharing drop column if exists portfolio;
--   delete from talent.plan_actions where type = 'mentor' or check_kind = 'mentor';
--   alter table talent.plan_actions drop constraint if exists plan_actions_type_check;
--   alter table talent.plan_actions add constraint plan_actions_type_check
--     check (type in ('skill', 'assessment', 'project', 'portfolio', 'pod', 'event', 'learning', 'other'));
--   alter table talent.plan_actions drop constraint if exists plan_actions_check_kind_check;
--   alter table talent.plan_actions add constraint plan_actions_check_kind_check
--     check (check_kind in ('rated', 'level', 'confirmed', 'pod', 'course'));
-- ============================================================================

begin;

create table if not exists talent.mentor_milestones (
  id         uuid primary key default gen_random_uuid(),
  mentee_id  uuid not null references public.members (id) on delete cascade,
  mentor_id  uuid not null references public.members (id) on delete cascade,
  title      text not null check (char_length(title) between 3 and 200),
  due_on     date,
  goal_id    uuid references talent.plan_goals (id) on delete set null,
  status     text not null default 'agreed' check (status in ('agreed', 'done')),
  done_at    timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mentor_milestones_done_check check ((status = 'done') = (done_at is not null)),
  constraint mentor_milestones_not_self check (mentee_id <> mentor_id)
);
create index if not exists mentor_milestones_pair_idx on talent.mentor_milestones (mentee_id, mentor_id, created_at);
create index if not exists mentor_milestones_goal_idx on talent.mentor_milestones (goal_id) where goal_id is not null;

create table if not exists talent.mentor_feedback (
  id                uuid primary key default gen_random_uuid(),
  mentee_id         uuid not null references public.members (id) on delete cascade,
  mentor_id         uuid not null references public.members (id) on delete cascade,
  body              text not null check (char_length(body) between 3 and 2000),
  goal_id           uuid references talent.plan_goals (id) on delete set null,
  portfolio_item_id uuid references talent.portfolio_items (id) on delete set null,
  show_on_portfolio boolean not null default false,
  created_at        timestamptz not null default now(),
  constraint mentor_feedback_not_self check (mentee_id <> mentor_id),
  constraint mentor_feedback_show_check check (not show_on_portfolio or portfolio_item_id is not null)
);
create index if not exists mentor_feedback_pair_idx on talent.mentor_feedback (mentee_id, mentor_id, created_at);
create index if not exists mentor_feedback_item_idx on talent.mentor_feedback (portfolio_item_id)
  where portfolio_item_id is not null;

alter table talent.portfolio_items add column if not exists share_with_mentors boolean not null default false;
alter table talent.mentor_sharing add column if not exists portfolio boolean not null default false;

alter table talent.plan_actions drop constraint if exists plan_actions_type_check;
alter table talent.plan_actions add constraint plan_actions_type_check
  check (type in ('skill', 'assessment', 'project', 'portfolio', 'pod', 'event', 'learning', 'mentor', 'other'));
alter table talent.plan_actions drop constraint if exists plan_actions_check_kind_check;
alter table talent.plan_actions add constraint plan_actions_check_kind_check
  check (check_kind in ('rated', 'level', 'confirmed', 'pod', 'course', 'mentor'));

alter table talent.mentor_milestones enable row level security;
alter table talent.mentor_feedback enable row level security;
revoke all on talent.mentor_milestones, talent.mentor_feedback from public, anon, authenticated;
grant select, insert, update, delete on talent.mentor_milestones, talent.mentor_feedback to platform_gateway;
drop policy if exists mentor_milestones_gateway on talent.mentor_milestones;
create policy mentor_milestones_gateway on talent.mentor_milestones
  for all to platform_gateway using (true) with check (true);
drop policy if exists mentor_feedback_gateway on talent.mentor_feedback;
create policy mentor_feedback_gateway on talent.mentor_feedback
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): all three should be true.
select
  to_regclass('talent.mentor_milestones') is not null as has_milestones,
  to_regclass('talent.mentor_feedback') is not null as has_feedback,
  exists (select 1 from information_schema.columns
           where table_schema = 'talent' and table_name = 'portfolio_items'
             and column_name = 'share_with_mentors') as has_portfolio_sharing;
