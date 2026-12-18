-- Drive-managed access snapshots. Missing rows are revoked, never physically deleted.
create or replace function public.mat_sync_drive_access_snapshot(
  p_admins jsonb, p_premium jsonb,
  p_super_admin_email text default null,
  p_source_updated_at timestamptz default now()
)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_admin_emails text[] := array[]::text[];
  v_premium_ids text[] := array[]::text[];
  v_row jsonb; v_email text; v_user_id text;
  v_admin_count integer := 0; v_premium_count integer := 0;
  v_root text := lower(trim(coalesce(p_super_admin_email, '')));
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
     and current_setting('role', true) is distinct from 'service_role'
     and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'service role required';
  end if;
  if jsonb_typeof(p_admins) <> 'array' or jsonb_typeof(p_premium) <> 'array' then
    raise exception 'Both Drive snapshots must be JSON arrays';
  end if;
  if jsonb_array_length(p_admins) > 5000 or jsonb_array_length(p_premium) > 5000 then
    raise exception 'Drive snapshot exceeds the permitted row limit';
  end if;
  perform pg_advisory_xact_lock(hashtext('mat_drive_access_snapshot'));

  for v_row in select value from jsonb_array_elements(p_admins) loop
    v_email := lower(trim(coalesce(v_row->>'email', '')));
    if v_email = '' then raise exception 'Admin row is missing email'; end if;
    if coalesce(upper(v_row->>'status'), 'ACTIVE') not in ('ACTIVE','SUSPENDED','REMOVED') then
      raise exception 'Invalid admin status for %', v_email;
    end if;
    if coalesce(upper(v_row->>'role'), 'ADMIN') not in ('ADMIN','SUPER_ADMIN') then
      raise exception 'Invalid admin role for %', v_email;
    end if;
    v_admin_emails := array_append(v_admin_emails, v_email);
    insert into public.mat_admin_members
      (email,user_id,role,status,added_at,added_by,suspended_until,updated_at,updated_by)
    values
      (v_email,nullif(v_row->>'user_id',''),coalesce(upper(v_row->>'role'),'ADMIN'),
       coalesce(upper(v_row->>'status'),'ACTIVE'),
       coalesce(nullif(v_row->>'added_at','')::timestamptz,p_source_updated_at),
       nullif(v_row->>'added_by',''),nullif(v_row->>'suspended_until','')::timestamptz,
       p_source_updated_at,'Google Drive sync')
    on conflict (email) do update set
      user_id=excluded.user_id,role=excluded.role,status=excluded.status,
      added_at=excluded.added_at,added_by=excluded.added_by,
      suspended_until=excluded.suspended_until,updated_at=excluded.updated_at,updated_by=excluded.updated_by;
    v_admin_count := v_admin_count + 1;
  end loop;

  if v_root <> '' then
    v_admin_emails := array_append(v_admin_emails,v_root);
    insert into public.mat_admin_members(email,role,status,added_at,updated_at,updated_by)
    values(v_root,'SUPER_ADMIN','ACTIVE',p_source_updated_at,p_source_updated_at,'Script Properties')
    on conflict(email) do update set role='SUPER_ADMIN',status='ACTIVE',
      updated_at=excluded.updated_at,updated_by=excluded.updated_by;
  end if;

  update public.mat_admin_members set status='REMOVED',updated_at=p_source_updated_at,updated_by='Google Drive snapshot'
   where not (email=any(v_admin_emails)) and status<>'REMOVED';

  for v_row in select value from jsonb_array_elements(p_premium) loop
    v_user_id := trim(coalesce(v_row->>'user_id',''));
    v_email := lower(trim(coalesce(v_row->>'email','')));
    if v_user_id = '' then raise exception 'Premium access row is missing user_id'; end if;
    if coalesce(upper(v_row->>'status'),'ACTIVE') not in ('ACTIVE','REVOKED') then
      raise exception 'Invalid premium status for %',v_user_id;
    end if;
    v_premium_ids := array_append(v_premium_ids,v_user_id);
    insert into public.mat_premium_name_access
      (user_id,email,name_snapshot,status,granted_at,granted_by,updated_at,updated_by)
    values(v_user_id,nullif(v_email,''),coalesce(v_row->>'name',''),
      coalesce(upper(v_row->>'status'),'ACTIVE'),
      coalesce(nullif(v_row->>'granted_at','')::timestamptz,p_source_updated_at),
      nullif(v_row->>'granted_by',''),p_source_updated_at,'Google Drive sync')
    on conflict(user_id) do update set email=excluded.email,name_snapshot=excluded.name_snapshot,
      status=excluded.status,granted_at=excluded.granted_at,granted_by=excluded.granted_by,
      updated_at=excluded.updated_at,updated_by=excluded.updated_by;
    v_premium_count := v_premium_count + 1;
  end loop;

  update public.mat_premium_name_access set status='REVOKED',updated_at=p_source_updated_at,updated_by='Google Drive snapshot'
   where not (user_id=any(v_premium_ids)) and status<>'REVOKED';

  return jsonb_build_object('success',true,'adminRowsSynced',v_admin_count,
    'premiumRowsSynced',v_premium_count,'sourceUpdatedAt',p_source_updated_at,'source','Google Drive');
end;
$$;
revoke all on function public.mat_sync_drive_access_snapshot(jsonb,jsonb,text,timestamptz) from public,anon,authenticated;
grant execute on function public.mat_sync_drive_access_snapshot(jsonb,jsonb,text,timestamptz) to service_role;
