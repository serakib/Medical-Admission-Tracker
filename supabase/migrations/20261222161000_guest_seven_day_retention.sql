-- Automatically hard-delete Guest accounts and their server-side operational data
-- once their original creation time is at least seven days old. Registered accounts
-- are deliberately excluded and remain governed by their own account lifecycle.

create index if not exists idx_mat_students_guest_retention
  on public.mat_students (created_at)
  where account_type = 'GUEST';

create or replace function public.mat_process_expired_guest_accounts()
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
    where account_type = 'GUEST'
      and created_at <= now() - interval '7 days'
    order by created_at
    limit 100
    for update skip locked
  loop
    v_result := public.mat_delete_user_operational_data(v_user.user_id);
    if coalesce((v_result->>'deleted')::boolean, false) then
      v_processed := v_processed + 1;
    end if;
  end loop;
  return v_processed;
end;
$function$;

revoke all on function public.mat_process_expired_guest_accounts() from public, anon, authenticated;
grant execute on function public.mat_process_expired_guest_accounts() to service_role;

do $schedule$
begin
  if not exists (
    select 1 from cron.job where jobname = 'mat-expire-guest-accounts-seven-days'
  ) then
    perform cron.schedule(
      'mat-expire-guest-accounts-seven-days',
      '*/15 * * * *',
      'select public.mat_process_expired_guest_accounts();'
    );
  end if;
end;
$schedule$;
