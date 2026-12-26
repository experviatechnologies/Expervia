-- ============================================================================
-- 106  Referral codes follow a pod's "main community" flag (26 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 73. Idempotent (safe to re-run).
--
-- A Pod Leader leads a pod that is NOT the Main Community (is_pod_leader, SQL
-- 73). Codes were re-checked when a pod role or a member's status changed,
-- but not when a pod itself was switched to or from the Main Community. Now
-- that change re-checks every Lead and Co-lead of the pod: leaders of a pod
-- that becomes the Main Community have their link paused (unless they lead
-- another pod), and leaders of a pod that stops being it get their link.
-- ============================================================================

create or replace function public.pods_sync_referral_codes()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select distinct pm.member_id
    from public.pod_memberships pm
    where pm.pod_id = new.id
      and pm.role_in_pod in ('lead','co_lead')
  loop
    perform public.sync_referral_code(r.member_id);
  end loop;
  return null;
end $$;

drop trigger if exists pods_referral_codes on public.pods;
create trigger pods_referral_codes
  after update of is_main on public.pods
  for each row
  when (old.is_main is distinct from new.is_main)
  execute function public.pods_sync_referral_codes();

-- Catch up anything that drifted before this trigger existed.
do $$
declare r record;
begin
  for r in
    select distinct pm.member_id
    from public.pod_memberships pm
    where pm.role_in_pod in ('lead','co_lead')
  loop
    perform public.sync_referral_code(r.member_id);
  end loop;
end $$;
