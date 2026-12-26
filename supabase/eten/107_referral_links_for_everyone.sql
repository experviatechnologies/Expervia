-- ============================================================================
-- 107  A referral link for every member (26 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 73-75 and 106. Idempotent (safe to re-run).
--
-- Until now only Pod Leaders had a link (SQL 73). Management decision, 26 Dec
-- 2026: every member gets one. Rules:
--
--   * Who: every active member who has signed in at least once (claimed),
--     except operations staff. New members get theirs at first sign-in.
--   * Codes: Pod Leaders keep their PL- codes, so links already shared keep
--     working. Everyone else gets ET-XXXXXX. A code never changes after it
--     is made, even if its owner later becomes or stops being a leader.
--   * Pausing: a link pauses automatically when the account stops being
--     active (reason "Account not active") and comes back when it is active
--     again. Links paused only because the leader role was removed come back
--     now, since leading a pod is no longer needed. A link staff paused for
--     any other reason stays paused.
--
-- Being a Pod Leader still matters elsewhere (leaderboard, stewardship); the
-- app decides that with is_pod_leader(), not from who holds a code.
-- ============================================================================

-- Codes with a chosen prefix (PL- for leaders, ET- for members).
create or replace function public.new_referral_code(p_prefix text)
returns text language plpgsql volatile as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  bytes bytea := uuid_send(gen_random_uuid());
  out text := p_prefix || '-';
begin
  for i in 0..5 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % length(alphabet)) + 1, 1);
  end loop;
  return out;
end $$;

-- Who may have a working referral link.
create or replace function public.is_referral_eligible(p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.members m
    where m.id = p_member
      and m.status = 'active'
      and m.claimed_at is not null
      and m.role <> 'operations'
  );
$$;

-- Give an eligible member their code, restore one that was paused
-- automatically, or pause the code of someone no longer eligible.
create or replace function public.sync_referral_code(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_code public.referral_codes%rowtype;
  v_try int := 0;
  v_prefix text;
begin
  select * into v_code from public.referral_codes where member_id = p_member;

  if public.is_referral_eligible(p_member) then
    if not found then
      v_prefix := case when public.is_pod_leader(p_member) then 'PL' else 'ET' end;
      loop
        v_try := v_try + 1;
        begin
          insert into public.referral_codes (member_id, code)
          values (p_member, public.new_referral_code(v_prefix));
          exit;
        exception when unique_violation then
          -- Code collision (retry) or a concurrent insert for this member.
          if exists (select 1 from public.referral_codes where member_id = p_member) then
            exit;
          end if;
          if v_try >= 8 then raise; end if;
        end;
      end loop;
    elsif v_code.status = 'suspended'
      and v_code.status_reason in ('Pod Leader role removed', 'Account not active') then
      update public.referral_codes
        set status = 'active', status_reason = 'Restored automatically',
            status_changed_at = now(), status_changed_by = null
        where id = v_code.id;
    end if;
  elsif found and v_code.status = 'active' then
    update public.referral_codes
      set status = 'suspended', status_reason = 'Account not active',
          status_changed_at = now(), status_changed_by = null
      where id = v_code.id;
  end if;
end $$;

-- Members: on creation, and when status, sign-in or platform role changes.
create or replace function public.members_sync_referral_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.sync_referral_code(new.id);
  return null;
end $$;

drop trigger if exists members_referral_code on public.members;
create trigger members_referral_code
  after update of status, claimed_at, role on public.members
  for each row
  when (old.status is distinct from new.status
        or old.claimed_at is distinct from new.claimed_at
        or old.role is distinct from new.role)
  execute function public.members_sync_referral_code();

drop trigger if exists members_referral_code_insert on public.members;
create trigger members_referral_code_insert
  after insert on public.members
  for each row execute function public.members_sync_referral_code();

-- The pod triggers from 73 and 106 still call sync_referral_code; with this
-- version they only matter for the PL-/ET- prefix of a brand-new code.

-- ---------------------------------------------------------------------------
-- Backfill: a code for every eligible member, and fix any paused codes.
-- ---------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select m.id from public.members m
    union
    select rc.member_id from public.referral_codes rc
  loop
    perform public.sync_referral_code(r.id);
  end loop;
end $$;

-- Check:
-- select left(code, 2) as kind, status, count(*) from public.referral_codes
-- group by 1, 2 order by 1, 2;
