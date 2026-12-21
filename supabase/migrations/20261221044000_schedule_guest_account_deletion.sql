CREATE OR REPLACE FUNCTION public.mat_delete_user_operational_data(p_user_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_student public.mat_students%rowtype;
  v_counts jsonb := '{}'::jsonb;
  v_count bigint;
  v_registered_hash text;
  v_guest_hash text;
begin
  if coalesce(trim(p_user_id),'')='' then
    raise exception 'A verified user ID is required.';
  end if;

  select * into v_student
  from public.mat_students
  where user_id=p_user_id
  for update;

  if not found then raise exception 'Student profile not found.'; end if;
  if v_student.account_type not in ('REGISTERED','GUEST') then
    raise exception 'This endpoint is only for registered accounts.';
  end if;

  if exists (
    select 1 from public.mat_admin_members
    where lower(email)=lower(coalesce(v_student.email,''))
      and role='SUPER_ADMIN' and status='ACTIVE'
  ) then
    raise exception 'Super Admin account deletion is disabled.';
  end if;

  v_registered_hash := encode(extensions.digest('account:REGISTERED:'||p_user_id,'sha256'),'hex');
  v_guest_hash := encode(extensions.digest('account:GUEST:'||p_user_id,'sha256'),'hex');

  delete from public.mat_user_notification_states where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('notificationState',v_count);

  delete from public.mat_activity_events where user_id=p_user_id or recipient_user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('activityEvents',v_count);

  delete from public.mat_friend_connections where user_a=p_user_id or user_b=p_user_id
    or from_user_id=p_user_id or to_user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('friendConnections',v_count);

  delete from public.mat_exam_attempts where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('examAttempts',v_count);

  delete from public.mat_reward_ledger where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('rewardLedger',v_count);

  delete from public.mat_idempotency_keys where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('idempotencyKeys',v_count);

  delete from public.mat_pb_entries where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('pbEntries',v_count);

  delete from public.mat_rank_history where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('rankHistory',v_count);

  delete from public.mat_promo_redemptions where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('promoRedemptions',v_count);

  delete from public.mat_member_promos where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('memberPromos',v_count);

  delete from public.mat_premium_name_access where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('premiumNameAccess',v_count);

  delete from public.mat_user_presence where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('presence',v_count);

  delete from public.mat_guest_deletion_requests
    where target_user_id=p_user_id or requested_by=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('guestDeletionRequests',v_count);

  delete from public.mat_guest_deletion_audit where target_user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('guestDeletionAudit',v_count);

  delete from public.mat_admin_audit where actor_user_id=p_user_id or target_user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('adminAudit',v_count);

  delete from public.mat_admin_members
    where user_id=p_user_id or lower(email)=lower(coalesce(v_student.email,''));
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('adminMembership',v_count);

  delete from public.mat_site_likes
    where visitor_hash in (v_registered_hash,v_guest_hash);
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('siteLikes',v_count);

  delete from public.mat_user_state where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('userState',v_count);

  delete from public.mat_students where user_id=p_user_id;
  get diagnostics v_count = row_count;
  v_counts := v_counts || jsonb_build_object('studentProfile',v_count);

  return jsonb_build_object('success',true,'deleted',true,'userId',p_user_id,'counts',v_counts);
end;
$function$;

create or replace function public.mat_process_due_guest_deletions()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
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
$function$;

revoke all on function public.mat_process_due_guest_deletions() from public, anon, authenticated;
grant execute on function public.mat_process_due_guest_deletions() to service_role;

do $schedule$
begin
  if not exists (select 1 from cron.job where jobname='mat-process-due-guest-deletions') then
    perform cron.schedule('mat-process-due-guest-deletions','*/15 * * * *',
      'select public.mat_process_due_guest_deletions();');
  end if;
end;
$schedule$;
