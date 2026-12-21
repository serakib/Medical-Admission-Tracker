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
  if v_student.account_type <> 'REGISTERED' then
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
$function$
