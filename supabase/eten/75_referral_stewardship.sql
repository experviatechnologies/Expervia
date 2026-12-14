-- ============================================================================
-- ETEN - 75 - Referral stewardship (step 6 of 6) (14 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 73 and 74. Idempotent (safe to re-run).
--
-- Two separate ideas:
--   referred by  referral_attributions.referrer_member_id: who gets the
--                credit. Only changed by an admin correction.
--   steward      referral_attributions.steward_member_id: the Pod Leader
--                looking after the person now. Starts as the referrer;
--                admins can hand people to another leader (for example when
--                a leader steps down) without moving the credit.
--
-- referral_check_ins: short check-ins and notes a steward logs about their
-- people. Read and written only by the server (service role), like the other
-- referral tables: RLS on, no policies. Members never see them.
-- ============================================================================

alter table public.referral_attributions
  add column if not exists steward_member_id uuid
    references public.members (id) on delete set null,
  add column if not exists steward_assigned_at timestamptz;

update public.referral_attributions
  set steward_member_id = referrer_member_id,
      steward_assigned_at = attributed_at
  where steward_member_id is null;

create index if not exists referral_attributions_steward_idx
  on public.referral_attributions (steward_member_id);

-- The referrer looks after their people unless an admin says otherwise.
create or replace function public.referral_default_steward()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.steward_member_id is null then
    new.steward_member_id := new.referrer_member_id;
    new.steward_assigned_at := coalesce(new.attributed_at, now());
  end if;
  return new;
end $$;

drop trigger if exists referral_attributions_default_steward
  on public.referral_attributions;
create trigger referral_attributions_default_steward
  before insert on public.referral_attributions
  for each row execute function public.referral_default_steward();

-- ---------------------------------------------------------------------------
-- Check-ins
-- ---------------------------------------------------------------------------
create table if not exists public.referral_check_ins (
  id              uuid primary key default gen_random_uuid(),
  attribution_id  uuid not null
                  references public.referral_attributions (id) on delete cascade,
  author_id       uuid references public.members (id) on delete set null,
  -- check_in: "I got in touch"; note: anything else worth remembering
  kind            text not null default 'check_in'
                  constraint referral_check_ins_kind_check
                  check (kind in ('check_in','note')),
  body            text not null
                  constraint referral_check_ins_body_check
                  check (char_length(btrim(body)) between 1 and 1000),
  created_at      timestamptz not null default now()
);

create index if not exists referral_check_ins_attribution_idx
  on public.referral_check_ins (attribution_id, created_at desc);

alter table public.referral_check_ins enable row level security;
revoke all on public.referral_check_ins from anon, authenticated;
