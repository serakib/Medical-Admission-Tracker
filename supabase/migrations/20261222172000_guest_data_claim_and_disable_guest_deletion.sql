-- Disable only the new seven-day Guest expiry policy.
-- Preserve the pre-existing 72-hour self-service/Admin Guest deletion workflow.
do $disable_seven_day_guest_expiry$
declare v_job record;
begin
  for v_job in
    select jobid from cron.job where jobname='mat-expire-guest-accounts-seven-days'
  loop
    perform cron.unschedule(v_job.jobid);
  end loop;
end;
$disable_seven_day_guest_expiry$;

create or replace function public.mat_process_expired_guest_accounts()
returns integer language plpgsql security definer set search_path=public,pg_temp
as $function$ begin return 0; end; $function$;
revoke all on function public.mat_process_expired_guest_accounts() from public,anon,authenticated;
grant execute on function public.mat_process_expired_guest_accounts() to service_role;

CREATE OR REPLACE FUNCTION public.mat_process_due_guest_deletions()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user record;
  v_result jsonb;
  v_processed integer := 0;
begin
  for v_user in
    select user_id
    from public.mat_students
    where account_type='GUEST'
      and guest_deletion_scheduled_at is not null
      and guest_deletion_scheduled_at <= now()
    order by guest_deletion_scheduled_at
    limit 100
    for update skip locked
  loop
    v_result := public.mat_delete_user_operational_data(v_user.user_id);
    if coalesce((v_result->>'deleted')::boolean,false) then
      v_processed := v_processed+1;
    end if;
  end loop;
  return v_processed;
end;
$function$


revoke all on function public.mat_process_due_guest_deletions() from public,anon,authenticated;
grant execute on function public.mat_process_due_guest_deletions() to service_role;
do $keep_existing_guest_deletion$
begin
  if not exists(select 1 from cron.job where jobname='mat-process-due-guest-deletions') then
    perform cron.schedule('mat-process-due-guest-deletions','*/15 * * * *',
      'select public.mat_process_due_guest_deletions();');
  end if;
end;
$keep_existing_guest_deletion$;

CREATE OR REPLACE FUNCTION public.mat_claim_guest_account(p_guest_token_hash text, p_registered_user_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_guest public.mat_students%rowtype;
  v_registered public.mat_students%rowtype;
  v_guest_id text;
  v_registered_hash text;
  v_guest_hash text;
  v_moved jsonb := '{}'::jsonb;
  v_count bigint := 0;
begin
  if coalesce(trim(p_guest_token_hash),'')='' or coalesce(trim(p_registered_user_id),'')='' then
    raise exception 'Guest token and registered user ID are required.';
  end if;

  select * into v_guest
  from public.mat_students
  where guest_token_hash=p_guest_token_hash and account_type='GUEST'
  for update;
  if not found then
    return jsonb_build_object('success',true,'claimed',false,'reason','guest_not_found');
  end if;
  v_guest_id := v_guest.user_id;
  if v_guest_id=p_registered_user_id then
    raise exception 'Guest and Registered identities cannot be the same.';
  end if;

  select * into v_registered
  from public.mat_students
  where user_id=p_registered_user_id and account_type='REGISTERED'
  for update;
  if not found then
    raise exception 'Registered account must exist before Guest data can be transferred.';
  end if;

  -- Keep Guest profile values where the newly registered profile is still blank.
  update public.mat_students
  set name=coalesce(nullif(name,''),nullif(v_guest.name,''),'Student'),
      college=coalesce(nullif(college,''),v_guest.college,''),
      batch=coalesce(nullif(batch,''),v_guest.batch,''),
      avatar=coalesce(nullif(avatar,''),v_guest.avatar,''),
      xp=greatest(xp,v_guest.xp),
      rp=greatest(rp,v_guest.rp),
      total_rp=greatest(total_rp,v_guest.total_rp),
      pb=greatest(pb,v_guest.pb),
      promo_pb=greatest(promo_pb,v_guest.promo_pb),
      level=greatest(level,v_guest.level),
      highest_weekly_rp=greatest(highest_weekly_rp,v_guest.highest_weekly_rp),
      highest_monthly_rp=greatest(highest_monthly_rp,v_guest.highest_monthly_rp),
      streak=greatest(streak,v_guest.streak),
      highest_streak=greatest(highest_streak,v_guest.highest_streak),
      last_streak_activity_date=greatest(last_streak_activity_date,v_guest.last_streak_activity_date),
      streak_activity_dates=case
        when jsonb_typeof(streak_activity_dates)='array' and jsonb_typeof(v_guest.streak_activity_dates)='array'
        then (select coalesce(jsonb_agg(value),'[]'::jsonb) from (select distinct value from jsonb_array_elements(streak_activity_dates || v_guest.streak_activity_dates)) x)
        else coalesce(streak_activity_dates,v_guest.streak_activity_dates,'[]'::jsonb) end,
      pb_entries=case
        when jsonb_typeof(pb_entries)='array' and jsonb_typeof(v_guest.pb_entries)='array'
        then (select coalesce(jsonb_agg(value),'[]'::jsonb) from (select distinct value from jsonb_array_elements(pb_entries || v_guest.pb_entries)) x)
        else coalesce(pb_entries,v_guest.pb_entries,'[]'::jsonb) end,
      mobile=coalesce(nullif(mobile,''),v_guest.mobile,''),
      blood_group=coalesce(nullif(blood_group,''),v_guest.blood_group,''),
      rank=case when v_guest.level>level then v_guest.rank else rank end,
      pb_settings=coalesce(v_guest.pb_settings,'{}'::jsonb)||coalesce(pb_settings,'{}'::jsonb),
      account_settings=coalesce(v_guest.account_settings,'{}'::jsonb)||coalesce(account_settings,'{}'::jsonb),
      public_profile=coalesce(v_guest.public_profile,'{}'::jsonb)||coalesce(public_profile,'{}'::jsonb),
      updated_at=now()
  where user_id=p_registered_user_id;

  -- Move append-only operational history; their stable IDs remain unchanged.
  update public.mat_exam_attempts set user_id=p_registered_user_id where user_id=v_guest_id;
  get diagnostics v_count=row_count; v_moved:=v_moved||jsonb_build_object('examAttempts',v_count);
  update public.mat_reward_ledger set user_id=p_registered_user_id where user_id=v_guest_id;
  get diagnostics v_count=row_count; v_moved:=v_moved||jsonb_build_object('rewardLedger',v_count);
  update public.mat_pb_entries set user_id=p_registered_user_id where user_id=v_guest_id;
  get diagnostics v_count=row_count; v_moved:=v_moved||jsonb_build_object('pbEntries',v_count);
  update public.mat_rank_history set user_id=p_registered_user_id where user_id=v_guest_id;
  get diagnostics v_count=row_count; v_moved:=v_moved||jsonb_build_object('rankHistory',v_count);
  update public.mat_promo_redemptions set user_id=p_registered_user_id where user_id=v_guest_id;
  get diagnostics v_count=row_count; v_moved:=v_moved||jsonb_build_object('promoRedemptions',v_count);
  update public.mat_idempotency_keys set user_id=p_registered_user_id where user_id=v_guest_id;
  get diagnostics v_count=row_count; v_moved:=v_moved||jsonb_build_object('idempotencyKeys',v_count);

  -- Preserve notification state, combining the JSON snapshots if both identities have one.
  if exists(select 1 from public.mat_user_notification_states where user_id=p_registered_user_id) then
    update public.mat_user_notification_states r
    set state=coalesce(g.state,'{}'::jsonb)||coalesce(r.state,'{}'::jsonb),updated_at=now()
    from public.mat_user_notification_states g
    where r.user_id=p_registered_user_id and g.user_id=v_guest_id;
    delete from public.mat_user_notification_states where user_id=v_guest_id;
  else
    update public.mat_user_notification_states set user_id=p_registered_user_id where user_id=v_guest_id;
  end if;

  -- Presence has one row per identity; retain the Registered row when present.
  if exists(select 1 from public.mat_user_presence where user_id=p_registered_user_id) then
    delete from public.mat_user_presence where user_id=v_guest_id;
  else
    update public.mat_user_presence set user_id=p_registered_user_id where user_id=v_guest_id;
  end if;

  -- Member promos are unique by user and promo hash.
  delete from public.mat_member_promos g
  where g.user_id=v_guest_id and exists(
    select 1 from public.mat_member_promos r
    where r.user_id=p_registered_user_id and r.promo_code_hash=g.promo_code_hash
  );
  update public.mat_member_promos set user_id=p_registered_user_id where user_id=v_guest_id;

  -- Premium-name access is a single row per user; preserve an existing registered grant.
  if exists(select 1 from public.mat_premium_name_access where user_id=p_registered_user_id) then
    delete from public.mat_premium_name_access where user_id=v_guest_id;
  else
    update public.mat_premium_name_access set user_id=p_registered_user_id where user_id=v_guest_id;
  end if;

  -- Repoint activity ownership and notification recipients.
  update public.mat_activity_events
  set user_id=case when user_id=v_guest_id then p_registered_user_id else user_id end,
      recipient_user_id=case when recipient_user_id=v_guest_id then p_registered_user_id else recipient_user_id end
  where user_id=v_guest_id or recipient_user_id=v_guest_id;

  -- Remove duplicate friend edges before repointing both endpoint representations.
  delete from public.mat_friend_connections g
  where (g.from_user_id=v_guest_id or g.to_user_id=v_guest_id or g.user_a=v_guest_id or g.user_b=v_guest_id)
    and exists (
      select 1 from public.mat_friend_connections r
      where r.record_id<>g.record_id
        and least(r.user_a,r.user_b)=least(
          case when g.user_a=v_guest_id then p_registered_user_id else g.user_a end,
          case when g.user_b=v_guest_id then p_registered_user_id else g.user_b end)
        and greatest(r.user_a,r.user_b)=greatest(
          case when g.user_a=v_guest_id then p_registered_user_id else g.user_a end,
          case when g.user_b=v_guest_id then p_registered_user_id else g.user_b end)
    );
  update public.mat_friend_connections
  set user_a=case when user_a=v_guest_id then p_registered_user_id else user_a end,
      user_b=case when user_b=v_guest_id then p_registered_user_id else user_b end,
      from_user_id=case when from_user_id=v_guest_id then p_registered_user_id else from_user_id end,
      to_user_id=case when to_user_id=v_guest_id then p_registered_user_id else to_user_id end,
      updated_at=now()
  where user_a=v_guest_id or user_b=v_guest_id or from_user_id=v_guest_id or to_user_id=v_guest_id;

  -- Merge the state snapshot, then remove the old Guest state row.
  if exists(select 1 from public.mat_user_state where user_id=p_registered_user_id) then
    update public.mat_user_state r set
      xp=greatest(r.xp,g.xp), rp=greatest(r.rp,g.rp), total_rp=greatest(r.total_rp,g.total_rp),
      pb=greatest(r.pb,g.pb), promo_pb=greatest(r.promo_pb,g.promo_pb),
      level=greatest(r.level,g.level),
      rank_progress_version=greatest(r.rank_progress_version,g.rank_progress_version),
      highest_weekly_rp=greatest(r.highest_weekly_rp,g.highest_weekly_rp),
      highest_monthly_rp=greatest(r.highest_monthly_rp,g.highest_monthly_rp),
      signup_telegram_sent=r.signup_telegram_sent or g.signup_telegram_sent,
      last_reward_attempt_id=coalesce(r.last_reward_attempt_id,g.last_reward_attempt_id),
      last_weekly_demotion_week=greatest(r.last_weekly_demotion_week,g.last_weekly_demotion_week),
      last_monthly_rank_review_month=greatest(r.last_monthly_rank_review_month,g.last_monthly_rank_review_month),
      last_weekly_promotion_review_date=greatest(r.last_weekly_promotion_review_date,g.last_weekly_promotion_review_date),
      last_weekly_rank_reset_week=greatest(r.last_weekly_rank_reset_week,g.last_weekly_rank_reset_week),
      streak=greatest(r.streak,g.streak), highest_streak=greatest(r.highest_streak,g.highest_streak),
      last_streak_activity_date=greatest(r.last_streak_activity_date,g.last_streak_activity_date),
      streak_activity_dates=case when jsonb_typeof(r.streak_activity_dates)='array' and jsonb_typeof(g.streak_activity_dates)='array'
        then (select coalesce(jsonb_agg(value),'[]'::jsonb) from (select distinct value from jsonb_array_elements(r.streak_activity_dates||g.streak_activity_dates)) x)
        else coalesce(r.streak_activity_dates,g.streak_activity_dates,'[]'::jsonb) end,
      pb_settings=coalesce(g.pb_settings,'{}'::jsonb)||coalesce(r.pb_settings,'{}'::jsonb),
      account_settings=coalesce(g.account_settings,'{}'::jsonb)||coalesce(r.account_settings,'{}'::jsonb),
      friends_include_pending=r.friends_include_pending or g.friends_include_pending,
      last_seen_at=greatest(r.last_seen_at,g.last_seen_at),
      guest_token_hash=null,guest_zero_rp_at=null,guest_deletion_requested_at=null,
      guest_deletion_scheduled_at=null,guest_deletion_reason=null,updated_at=now()
    from public.mat_user_state g
    where r.user_id=p_registered_user_id and g.user_id=v_guest_id;
    delete from public.mat_user_state where user_id=v_guest_id;
  else
    update public.mat_user_state set user_id=p_registered_user_id,account_type='REGISTERED',
      guest_token_hash=null,guest_zero_rp_at=null,guest_deletion_requested_at=null,
      guest_deletion_scheduled_at=null,guest_deletion_reason=null,updated_at=now()
    where user_id=v_guest_id;
  end if;

  v_guest_hash:=encode(extensions.digest('account:GUEST:'||v_guest_id,'sha256'),'hex');
  v_registered_hash:=encode(extensions.digest('account:REGISTERED:'||p_registered_user_id,'sha256'),'hex');
  if exists(select 1 from public.mat_site_likes where visitor_hash=v_registered_hash) then
    delete from public.mat_site_likes where visitor_hash=v_guest_hash;
  else
    update public.mat_site_likes set visitor_hash=v_registered_hash where visitor_hash=v_guest_hash;
  end if;

  -- The Guest identity row is retired only after all associated data has moved.
  delete from public.mat_students where user_id=v_guest_id and account_type='GUEST';

  return jsonb_build_object('success',true,'claimed',true,'guestUserId',v_guest_id,
    'registeredUserId',p_registered_user_id,'moved',v_moved);
end;
$function$

