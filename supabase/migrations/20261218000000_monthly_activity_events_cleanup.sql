-- Monthly cleanup for sent activity/notification events only.
-- User profiles, balances, exam attempts, friendships, reward ledgers,
-- promo records, and admin audit data are intentionally never deleted.
-- Runs at 00:00 UTC on day 1 (06:00 Asia/Dhaka).

create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.mat_cleanup_monthly_activity_events()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_month_start timestamptz;
  v_deleted bigint := 0;
begin
  v_month_start := date_trunc('month', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka';

  delete from public.mat_activity_events
  where sent_at is not null
    and sent_at < v_month_start;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.mat_cleanup_monthly_activity_events() from public, anon, authenticated;
grant execute on function public.mat_cleanup_monthly_activity_events() to service_role;

do $$
declare
  existing_job bigint;
begin
  select jobid into existing_job
  from cron.job
  where jobname = 'mat-monthly-activity-cleanup'
  limit 1;

  if existing_job is not null then
    perform cron.unschedule(existing_job);
  end if;

  perform cron.schedule(
    'mat-monthly-activity-cleanup',
    '0 0 1 * *',
    'select public.mat_cleanup_monthly_activity_events();'
  );
end;
$$;
