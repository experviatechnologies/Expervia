-- ============================================================================
-- 109  Automatic hand-over when a steward stops leading a pod (26 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 107 and 108. Idempotent (safe to re-run).
--
-- A steward (SQL 75) must be a current Pod Leader. Until now, when one
-- stepped down (role removed, pod made the Main Community, account
-- suspended or deactivated) their people waited for an admin ("Needs a new
-- steward"). Now they move at once to the person's own Pod Leader, by the
-- SQL 108 rule (pod_steward_for). If their pod has no other leader they are
-- left without a steward, and SQL 108's triggers give them one as soon as
-- the pod gets a leader. Credit (referred by) never changes.
--
-- Hooked into sync_referral_code, which already runs on every change that
-- can end someone's leadership (pod roles, member status/sign-in/role, and
-- the Main Community flag).
-- ============================================================================

-- Hand over everyone p_member looks after, if p_member no longer leads.
create or replace function public.release_referral_stewardships(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if public.is_pod_leader(p_member) then
    return;
  end if;
  for r in
    select id, referred_member_id
    from public.referral_attributions
    where steward_member_id = p_member and status <> 'void'
  loop
    update public.referral_attributions
      set steward_member_id = public.pod_steward_for(r.referred_member_id),
          steward_assigned_at = now()
      where id = r.id;
  end loop;
end $$;

-- sync_referral_code (SQL 107) plus the hand-over above.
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

  perform public.release_referral_stewardships(p_member);
end $$;

-- Catch up: anyone looked after by someone who no longer leads.
do $$
declare r record;
begin
  for r in
    select distinct steward_member_id as id
    from public.referral_attributions
    where steward_member_id is not null and status <> 'void'
  loop
    perform public.release_referral_stewardships(r.id);
  end loop;
end $$;
