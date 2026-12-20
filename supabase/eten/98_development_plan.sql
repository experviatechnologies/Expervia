-- ============================================================================
-- 98  ETEN Talent: development plan
-- ----------------------------------------------------------------------------
-- Run AFTER 97. Idempotent (safe to re-run).
--
--   1. talent.plan_goals: what a member is working towards, with a target date.
--   2. talent.plan_actions: the steps under a goal. A step taken from a
--      recommendation keeps the check that completes it (a skill rated, a
--      level reached, a level confirmed, a Pod joined), so it is ticked off
--      from the member record and not by hand.
--   3. talent.plan_recommendation_states: recommendations a member saved for
--      later or dismissed. Recommendations themselves are worked out by fixed
--      rules on each visit and are not stored.
-- A plan is private to the member: employers and staff screens never read it.
-- Removing a member removes their plan. No ETEN table, view or policy changes.
--
-- Rollback:
--   drop table if exists talent.plan_actions;
--   drop table if exists talent.plan_goals;
--   drop table if exists talent.plan_recommendation_states;
-- ============================================================================

begin;

create table if not exists talent.plan_goals (
  id             uuid primary key default gen_random_uuid(),
  member_id      uuid not null references public.members (id) on delete cascade,
  title          text not null check (char_length(title) between 3 and 160),
  target_on      date,
  -- The target role this goal was made for, if any
  career_role_id uuid references public.career_roles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists plan_goals_member_idx on talent.plan_goals (member_id, created_at);

create table if not exists talent.plan_actions (
  id           uuid primary key default gen_random_uuid(),
  goal_id      uuid not null references talent.plan_goals (id) on delete cascade,
  member_id    uuid not null references public.members (id) on delete cascade,
  title        text not null check (char_length(title) between 3 and 200),
  type         text not null check (type in ('skill', 'assessment', 'project', 'portfolio', 'pod', 'event', 'learning', 'other')),
  -- Which recommendation it came from; null when the member wrote it
  rec_key      text check (rec_key is null or char_length(rec_key) <= 160),
  -- What completes it from the member record; null when the member ticks it off
  check_kind   text check (check_kind in ('rated', 'level', 'confirmed', 'pod')),
  check_skills uuid[] not null default '{}',
  check_level  smallint check (check_level between 1 and 4),
  check_pod    text,
  due_on       date,
  status       text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  done_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint plan_actions_done_check check ((status = 'done') = (done_at is not null))
);
create index if not exists plan_actions_goal_idx on talent.plan_actions (goal_id, created_at);
create unique index if not exists plan_actions_rec_idx on talent.plan_actions (member_id, rec_key) where rec_key is not null;

create table if not exists talent.plan_recommendation_states (
  member_id  uuid not null references public.members (id) on delete cascade,
  rec_key    text not null check (char_length(rec_key) <= 160),
  state      text not null check (state in ('saved', 'dismissed')),
  updated_at timestamptz not null default now(),
  primary key (member_id, rec_key)
);

alter table talent.plan_goals enable row level security;
alter table talent.plan_actions enable row level security;
alter table talent.plan_recommendation_states enable row level security;
revoke all on talent.plan_goals, talent.plan_actions, talent.plan_recommendation_states from public, anon, authenticated;
grant select, insert, update, delete on talent.plan_goals, talent.plan_actions, talent.plan_recommendation_states to platform_gateway;

drop policy if exists plan_goals_gateway on talent.plan_goals;
create policy plan_goals_gateway on talent.plan_goals for all to platform_gateway using (true) with check (true);
drop policy if exists plan_actions_gateway on talent.plan_actions;
create policy plan_actions_gateway on talent.plan_actions for all to platform_gateway using (true) with check (true);
drop policy if exists plan_recommendation_states_gateway on talent.plan_recommendation_states;
create policy plan_recommendation_states_gateway on talent.plan_recommendation_states
  for all to platform_gateway using (true) with check (true);

commit;

-- Check (the SQL editor shows this result): the first two should be true, the last false.
select
  to_regclass('talent.plan_goals') is not null as has_plans,
  has_table_privilege('platform_gateway', 'talent.plan_actions', 'update') as gateway_can_save,
  has_table_privilege('authenticated', 'talent.plan_goals', 'select') as public_can_read;
