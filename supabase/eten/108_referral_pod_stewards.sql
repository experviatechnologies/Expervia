-- ============================================================================
-- 108  Pod Leaders look after people referred by members (26 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 75 and 107. Idempotent (safe to re-run).
--
-- Since SQL 107 every member can refer people, but looking after them (the
-- steward, SQL 75) stays a Pod Leader's job. Management decision, 26 Dec
-- 2026: the member keeps the credit; the steward is:
--
--   * the referrer, when the referrer is a Pod Leader (as before);
--   * otherwise the Pod Leader of the referred person's own pod: their
--     primary specialization pod first, then any other specialist pod they
--     belong to. The pod's Lead before a Co-lead, longest-serving first.
--
-- Someone who hasn't chosen a pod yet has no steward until they do; the
-- triggers below give them one the moment they choose a pod, join one, or
-- their pod gets a leader. An admin's hand-over (steward_member_id set by
-- hand) is never overwritten: only empty stewards are filled in.
-- ============================================================================

-- The Pod Leader who should look after p_member, or null.
create or replace function public.pod_steward_for(p_member uuid)
returns uuid language sql stable security definer set search_path = public as $$
  with mine as (
    -- The member's primary pod first, then their other pods.
    select pm.pod_id,
           case when pm.pod_id = pr.primary_specialization_pod_id then 0 else 1 end as rank_pod,
           pm.joined_at
    from public.pod_memberships pm
    left join public.profiles pr on pr.member_id = p_member
    where pm.member_id = p_member
    union
    select pr.primary_specialization_pod_id, 0, '-infinity'::timestamptz
    from public.profiles pr
    where pr.member_id = p_member and pr.primary_specialization_pod_id is not null
  )
  select lead.member_id
  from mine
  join public.pods p on p.id = mine.pod_id and coalesce(p.is_main, false) = false
  join public.pod_memberships lead
    on lead.pod_id = mine.pod_id and lead.role_in_pod in ('lead', 'co_lead')
  where lead.member_id <> p_member
    and public.is_pod_leader(lead.member_id)
  order by mine.rank_pod, mine.joined_at,
           case when lead.role_in_pod = 'lead' then 0 else 1 end,
           lead.joined_at, lead.member_id
  limit 1;
$$;

-- Steward for a new referral: the referrer if they lead a pod, else the
-- referred person's Pod Leader (may be null until they pick a pod).
create or replace function public.referral_default_steward()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.steward_member_id is null then
    if public.is_pod_leader(new.referrer_member_id) then
      new.steward_member_id := new.referrer_member_id;
    else
      new.steward_member_id := public.pod_steward_for(new.referred_member_id);
    end if;
    if new.steward_member_id is not null then
      new.steward_assigned_at := coalesce(new.attributed_at, now());
    end if;
  end if;
  return new;
end $$;

-- Fill in an empty steward for one referred member (if a leader is found).
create or replace function public.fill_referral_steward(p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_steward uuid;
begin
  if not exists (
    select 1 from public.referral_attributions
    where referred_member_id = p_member
      and steward_member_id is null
      and status <> 'void'
  ) then
    return;
  end if;
  v_steward := public.pod_steward_for(p_member);
  if v_steward is null then return; end if;
  update public.referral_attributions
    set steward_member_id = v_steward, steward_assigned_at = now()
    where referred_member_id = p_member
      and steward_member_id is null
      and status <> 'void';
end $$;

-- The referred person picks (or changes) their primary pod.
create or replace function public.profiles_fill_referral_steward()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.fill_referral_steward(new.member_id);
  return null;
end $$;

drop trigger if exists profiles_referral_steward on public.profiles;
create trigger profiles_referral_steward
  after insert or update of primary_specialization_pod_id on public.profiles
  for each row
  when (new.primary_specialization_pod_id is not null)
  execute function public.profiles_fill_referral_steward();

-- Pod roster changes: the person joins a pod, or a pod gets a leader (then
-- everyone in that pod still waiting for a steward gets one).
create or replace function public.pod_memberships_fill_referral_steward()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  perform public.fill_referral_steward(new.member_id);
  if new.role_in_pod in ('lead', 'co_lead') then
    for r in
      select ra.referred_member_id
      from public.referral_attributions ra
      join public.pod_memberships pm
        on pm.member_id = ra.referred_member_id and pm.pod_id = new.pod_id
      where ra.steward_member_id is null and ra.status <> 'void'
      union
      select ra.referred_member_id
      from public.referral_attributions ra
      join public.profiles pr
        on pr.member_id = ra.referred_member_id
       and pr.primary_specialization_pod_id = new.pod_id
      where ra.steward_member_id is null and ra.status <> 'void'
    loop
      perform public.fill_referral_steward(r.referred_member_id);
    end loop;
  end if;
  return null;
end $$;

drop trigger if exists pod_memberships_referral_steward on public.pod_memberships;
create trigger pod_memberships_referral_steward
  after insert or update of role_in_pod on public.pod_memberships
  for each row execute function public.pod_memberships_fill_referral_steward();

-- ---------------------------------------------------------------------------
-- Backfill: referrals from members who don't lead a pod, still looked after
-- by that member (the SQL 75 default), move to the person's Pod Leader. Then
-- fill in any empty stewards.
-- ---------------------------------------------------------------------------
update public.referral_attributions ra
  set steward_member_id = public.pod_steward_for(ra.referred_member_id),
      steward_assigned_at = now()
  where ra.steward_member_id = ra.referrer_member_id
    and ra.status <> 'void'
    and not public.is_pod_leader(ra.referrer_member_id);

do $$
declare r record;
begin
  for r in
    select distinct referred_member_id from public.referral_attributions
    where steward_member_id is null and status <> 'void'
  loop
    perform public.fill_referral_steward(r.referred_member_id);
  end loop;
end $$;

-- Check: who looks after whom.
-- select ra.referrer_member_id, ra.steward_member_id, ra.status
-- from public.referral_attributions ra order by ra.attributed_at desc;
