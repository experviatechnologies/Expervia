-- ============================================================================
-- ETEN - 83 - ETEN Talent: portfolio (18 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 78 and 80. Idempotent (safe to re-run).
--
-- Members record projects, practical assignments, work experience and
-- technical contributions (PRD PORT-001 to PORT-005, PORT-008), with links
-- and the ETEN skills each one shows. Items are the evidence a member will
-- attach when asking for a skill review (next steps of Phase 3).
--
--   talent.portfolio_items        one item; PRIVATE by default (decision D5)
--   talent.portfolio_item_skills  the ETEN skills an item shows
--
-- visibility: private (only the member) or employers (verified employers who
-- can already see the member profile, from Phase 4). Sharing with mentors
-- comes with mentor sharing in Phase 9.
-- review_status starts as member_submitted; only the review steps of Phase 3
-- change it. client_key lets the gateway ignore a double-submitted create.
-- No ETEN table, view or policy is changed.
--
-- Rollback:
--   drop table if exists talent.portfolio_item_skills;
--   drop table if exists talent.portfolio_items;
-- ============================================================================

do $$
begin
  if to_regclass('talent.audit_log') is null then
    raise exception 'talent schema not found: run file 78 first';
  end if;
  if to_regclass('public.career_roles') is null then
    raise exception 'career tables not found: run file 76 first';
  end if;
end $$;

create table if not exists talent.portfolio_items (
  id             uuid primary key default gen_random_uuid(),
  member_id      uuid not null references public.members (id) on delete cascade,
  kind           text not null check (kind in ('project', 'assignment', 'work', 'contribution')),
  title          text not null check (char_length(title) between 2 and 120),
  summary        text not null check (char_length(summary) between 10 and 1500),
  my_role        text check (char_length(my_role) <= 120),
  contribution   text check (char_length(contribution) <= 1500),
  outcome        text check (char_length(outcome) <= 1500),
  started_on     date,
  ended_on       date,
  -- Up to five links, each {"label": text, "url": https URL}; checked by the gateway.
  links          jsonb not null default '[]' check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 5),
  career_role_id uuid references public.career_roles (id) on delete set null,
  visibility     text not null default 'private' check (visibility in ('private', 'employers')),
  review_status  text not null default 'member_submitted'
                 check (review_status in ('member_submitted', 'in_review', 'reviewed')),
  client_key     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (ended_on is null or started_on is null or ended_on >= started_on)
);

create unique index if not exists portfolio_items_client_key_idx
  on talent.portfolio_items (member_id, client_key);
create index if not exists portfolio_items_member_idx
  on talent.portfolio_items (member_id, created_at desc);

create table if not exists talent.portfolio_item_skills (
  item_id  uuid not null references talent.portfolio_items (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  primary key (item_id, skill_id)
);
create index if not exists portfolio_item_skills_skill_idx on talent.portfolio_item_skills (skill_id);

alter table talent.portfolio_items enable row level security;
alter table talent.portfolio_item_skills enable row level security;
revoke all on talent.portfolio_items from public, anon, authenticated;
revoke all on talent.portfolio_item_skills from public, anon, authenticated;

grant select, insert, update, delete on talent.portfolio_items to platform_gateway;
grant select, insert, delete on talent.portfolio_item_skills to platform_gateway;

drop policy if exists portfolio_items_gateway on talent.portfolio_items;
create policy portfolio_items_gateway on talent.portfolio_items
  for all to platform_gateway using (true) with check (true);

drop policy if exists portfolio_item_skills_gateway on talent.portfolio_item_skills;
create policy portfolio_item_skills_gateway on talent.portfolio_item_skills
  for all to platform_gateway using (true) with check (true);

-- ---------------------------------------------------------------------------
-- Check (the SQL editor shows this result)
-- ---------------------------------------------------------------------------
select
  has_table_privilege('platform_gateway', 'talent.portfolio_items', 'insert') as gateway_can_add,
  has_table_privilege('authenticated', 'talent.portfolio_items', 'select') as members_read_directly,
  (select count(*) from talent.portfolio_items) as items_so_far;
