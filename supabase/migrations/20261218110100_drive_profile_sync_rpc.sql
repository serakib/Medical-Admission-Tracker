-- Merge Drive-owned identity/profile fields without overwriting operational state or balances.
create or replace function public.mat_sync_drive_profiles(p_profiles jsonb)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_row jsonb; v_user_id text; v_account_type text; v_count integer := 0;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role'
     and current_setting('role', true) is distinct from 'service_role'
     and session_user not in ('postgres','supabase_admin') then
    raise exception 'service role required';
  end if;
  if jsonb_typeof(p_profiles) <> 'array' then raise exception 'Profiles must be a JSON array'; end if;
  if jsonb_array_length(p_profiles) > 1000 then raise exception 'Profile batch exceeds 1000 rows'; end if;
  for v_row in select value from jsonb_array_elements(p_profiles) loop
    v_user_id := trim(coalesce(v_row->>'user_id',''));
    v_account_type := upper(trim(coalesce(v_row->>'account_type','')));
    if v_user_id = '' then raise exception 'Profile row is missing user_id'; end if;
    if v_account_type not in ('REGISTERED','GUEST') then raise exception 'Invalid account_type for user %',v_user_id; end if;
    if jsonb_typeof(coalesce(v_row->'public_profile','{}'::jsonb)) <> 'object' then
      raise exception 'public_profile must be an object for user %',v_user_id;
    end if;
    insert into public.mat_students(user_id,account_type,email,name,college,batch,avatar,public_profile,updated_at)
    values(v_user_id,v_account_type,nullif(lower(trim(coalesce(v_row->>'email',''))),''),
      coalesce(v_row->>'name',''),coalesce(v_row->>'college',''),coalesce(v_row->>'batch',''),
      coalesce(v_row->>'avatar',''),coalesce(v_row->'public_profile','{}'::jsonb),now())
    on conflict(user_id) do update set
      account_type=excluded.account_type,email=excluded.email,name=excluded.name,
      college=excluded.college,batch=excluded.batch,avatar=excluded.avatar,
      public_profile=coalesce(public.mat_students.public_profile,'{}'::jsonb)||excluded.public_profile,
      updated_at=now();
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('success',true,'profilesSynced',v_count,'source','Google Drive');
end;
$$;
revoke all on function public.mat_sync_drive_profiles(jsonb) from public,anon,authenticated;
grant execute on function public.mat_sync_drive_profiles(jsonb) to service_role;
