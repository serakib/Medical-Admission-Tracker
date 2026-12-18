begin;

-- One operational state row per website account. Google Drive Students remains
-- the profile authority; user_id deliberately has no FK to mat_students.
create table if not exists public.mat_user_state (
  user_id text primary key,
  account_type text not null default 'REGISTERED'
    check (account_type in ('REGISTERED','GUEST')),
  xp bigint not null default 0 check (xp >= 0),
  rp bigint not null default 0 check (rp >= 0),
  total_rp bigint not null default 0 check (total_rp >= 0),
  pb numeric(20,4) not null default 0 check (pb >= 0),
  promo_pb numeric(20,4) not null default 0 check (promo_pb >= 0),
  rank_progress_version integer not null default 2,
  level integer not null default 1 check (level >= 1),
  rank text not null default 'Bronze V',
  highest_weekly_rp bigint not null default 0 check (highest_weekly_rp >= 0),
  highest_monthly_rp bigint not null default 0 check (highest_monthly_rp >= 0),
  streak integer not null default 0 check (streak >= 0),
  highest_streak integer not null default 0 check (highest_streak >= 0),
  last_streak_activity_date date,
  streak_activity_dates jsonb not null default '[]'::jsonb
    check (jsonb_typeof(streak_activity_dates) = 'array'),
  guest_token_hash text unique,
  guest_zero_rp_at timestamptz,
  guest_deletion_requested_at timestamptz,
  guest_deletion_scheduled_at timestamptz,
  guest_deletion_reason text,
  friends_include_pending boolean not null default false,
  signup_telegram_sent boolean not null default false,
  last_reward_attempt_id text,
  last_weekly_demotion_week text,
  last_monthly_rank_review_month text,
  last_weekly_promotion_review_date date,
  last_weekly_rank_reset_week date,
  last_seen_at timestamptz,
  pb_settings jsonb not null default '{}'::jsonb
    check (jsonb_typeof(pb_settings) = 'object'),
  account_settings jsonb not null default '{}'::jsonb
    check (jsonb_typeof(account_settings) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.mat_user_state is
'Operational account balances, progress, rank, streak, guest token and settings. Profile identity/details remain in the Google Drive Students sheet. No FK to mat_students.';
comment on column public.mat_user_state.pb is
'Current spendable PB balance. Exam PB conversion is tracked by mat_pb_entries; non-exam PB remains permanent.';
comment on column public.mat_user_state.total_rp is
'Cumulative lifetime RP; must never be reset by weekly rank reviews.';

create index if not exists mat_user_state_rank_idx
  on public.mat_user_state (rank, rp desc);
create index if not exists mat_user_state_last_seen_idx
  on public.mat_user_state (last_seen_at desc);
create index if not exists mat_user_state_guest_cleanup_idx
  on public.mat_user_state (guest_deletion_scheduled_at)
  where account_type = 'GUEST';

-- PB provenance and two-hour exam conversion queue. No PB expiry field exists.
create table if not exists public.mat_pb_entries (
  entry_id uuid primary key default gen_random_uuid(),
  user_id text not null,
  source_event_key text not null unique,
  source_type text not null
    check (source_type in ('EXAM','PROMO','ADMIN','REWARD','ADJUSTMENT','OTHER')),
  source_reference text,
  amount numeric(20,4) not null check (amount > 0),
  lifecycle_status text not null
    check (lifecycle_status in ('PENDING_CONVERSION','PERMANENT','CONVERTED','REVOKED')),
  earned_at timestamptz not null default now(),
  converts_at timestamptz,
  converted_at timestamptz,
  converted_to_reward_event_key text
    references public.mat_reward_ledger(event_key) on update cascade on delete set null,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  constraint mat_pb_entries_source_lifecycle_ck check (
    (source_type = 'EXAM' and converts_at is not null
      and lifecycle_status in ('PENDING_CONVERSION','CONVERTED','REVOKED'))
    or
    (source_type <> 'EXAM' and converts_at is null
      and lifecycle_status in ('PERMANENT','REVOKED'))
  ),
  constraint mat_pb_entries_conversion_ck check (
    (lifecycle_status = 'CONVERTED'
      and converted_at is not null
      and converted_to_reward_event_key is not null)
    or
    (lifecycle_status <> 'CONVERTED'
      and converted_at is null
      and converted_to_reward_event_key is null)
  )
);
comment on table public.mat_pb_entries is
'PB source ledger. Exam PB becomes eligible for RP conversion at earned_at + 2 hours; every non-exam source is permanent. No expiry settings or expiry labels.';
create index if not exists mat_pb_entries_user_earned_idx
  on public.mat_pb_entries (user_id, earned_at desc);
create index if not exists mat_pb_entries_due_idx
  on public.mat_pb_entries (converts_at, user_id)
  where lifecycle_status = 'PENDING_CONVERSION';

create table if not exists public.mat_user_presence (
  user_id text primary key,
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  updated_at timestamptz not null default now()
);
create index if not exists mat_user_presence_expires_idx
  on public.mat_user_presence (expires_at);

create table if not exists public.mat_rank_history (
  id bigint generated always as identity primary key,
  user_id text not null,
  event_key text unique,
  reason text not null,
  rank_before text,
  rank_after text not null,
  rp_before bigint not null default 0,
  rp_after bigint not null default 0,
  weekly_rp bigint,
  monthly_rp bigint,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists mat_rank_history_user_created_idx
  on public.mat_rank_history (user_id, created_at desc);

create table if not exists public.mat_admin_members (
  email text primary key,
  user_id text,
  role text not null default 'ADMIN'
    check (role in ('SUPER_ADMIN','ADMIN')),
  status text not null default 'ACTIVE'
    check (status in ('ACTIVE','SUSPENDED','REMOVED')),
  added_at timestamptz not null default now(),
  added_by text,
  suspended_until timestamptz,
  updated_at timestamptz not null default now(),
  updated_by text
);
create unique index if not exists mat_admin_members_user_id_uidx
  on public.mat_admin_members (user_id) where user_id is not null;
create index if not exists mat_admin_members_status_idx
  on public.mat_admin_members (status, role);

create table if not exists public.mat_premium_name_access (
  user_id text primary key,
  email text,
  name_snapshot text not null default '',
  status text not null default 'ACTIVE'
    check (status in ('ACTIVE','REVOKED')),
  granted_at timestamptz not null default now(),
  granted_by text,
  updated_at timestamptz not null default now(),
  updated_by text
);
create unique index if not exists mat_premium_name_access_active_email_uidx
  on public.mat_premium_name_access (lower(email))
  where email is not null and status = 'ACTIVE';

create table if not exists public.mat_guest_deletion_requests (
  request_id text primary key,
  target_user_id text not null,
  status text not null default 'PENDING'
    check (status in ('PENDING','APPROVED','REJECTED','CANCELLED','COMPLETED')),
  requested_by text not null,
  requested_at timestamptz not null default now(),
  reason text not null,
  reviewed_by text,
  reviewed_at timestamptz,
  decision text,
  scheduled_at timestamptz,
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object'),
  updated_at timestamptz not null default now()
);
create unique index if not exists mat_guest_deletion_one_pending_uidx
  on public.mat_guest_deletion_requests (target_user_id)
  where status = 'PENDING';
create index if not exists mat_guest_deletion_requests_status_idx
  on public.mat_guest_deletion_requests (status, requested_at desc);

create table if not exists public.mat_guest_deletion_audit (
  event_id text primary key,
  target_user_id text not null,
  event text not null,
  actor_email text,
  actor_role text,
  event_at timestamptz not null default now(),
  previous_deadline timestamptz,
  new_deadline timestamptz,
  notes text not null default '',
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object')
);
create index if not exists mat_guest_deletion_audit_target_idx
  on public.mat_guest_deletion_audit (target_user_id, event_at desc);

create table if not exists public.mat_system_state (
  state_key text primary key,
  state_value jsonb not null default '{}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now()
);
create table if not exists public.mat_leaderboard_snapshots (
  snapshot_key text primary key,
  period text not null,
  window_start timestamptz,
  window_end timestamptz,
  payload jsonb not null default '[]'::jsonb
    check (jsonb_typeof(payload) in ('array','object')),
  generated_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object')
);
create index if not exists mat_leaderboard_snapshots_period_idx
  on public.mat_leaderboard_snapshots (period, generated_at desc);

alter table public.mat_member_promos
  add column if not exists promo_kind text not null default 'MEMBER';
alter table public.mat_member_promos
  add column if not exists target_email text;
alter table public.mat_member_promos
  add column if not exists updated_by text;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.mat_member_promos'::regclass
      and conname = 'mat_member_promos_promo_kind_ck'
  ) then
    alter table public.mat_member_promos
      add constraint mat_member_promos_promo_kind_ck
      check (promo_kind in ('MEMBER','ADMIN'));
  end if;
end $$;
create index if not exists mat_member_promos_user_kind_idx
  on public.mat_member_promos (user_id, promo_kind, active);

alter table public.mat_promo_redemptions
  add column if not exists promo_type text;
alter table public.mat_promo_redemptions
  add column if not exists period_key text;
alter table public.mat_promo_redemptions
  add column if not exists limit_period text;
alter table public.mat_promo_redemptions
  add column if not exists limit_window text;
alter table public.mat_promo_redemptions
  add column if not exists reward_pb numeric(20,4)
    check (reward_pb is null or reward_pb >= 0);

alter table public.mat_activity_events
  add column if not exists recipient_user_id text;
alter table public.mat_activity_events
  add column if not exists source_event_key text;
create index if not exists mat_activity_events_recipient_created_idx
  on public.mat_activity_events (recipient_user_id, created_at desc)
  where recipient_user_id is not null;

alter table public.mat_user_state enable row level security;
alter table public.mat_pb_entries enable row level security;
alter table public.mat_user_presence enable row level security;
alter table public.mat_rank_history enable row level security;
alter table public.mat_admin_members enable row level security;
alter table public.mat_premium_name_access enable row level security;
alter table public.mat_guest_deletion_requests enable row level security;
alter table public.mat_guest_deletion_audit enable row level security;
alter table public.mat_system_state enable row level security;
alter table public.mat_leaderboard_snapshots enable row level security;

revoke all on table
  public.mat_user_state, public.mat_pb_entries, public.mat_user_presence,
  public.mat_rank_history, public.mat_admin_members, public.mat_premium_name_access,
  public.mat_guest_deletion_requests, public.mat_guest_deletion_audit,
  public.mat_system_state, public.mat_leaderboard_snapshots
from public, anon, authenticated;

grant all on table
  public.mat_user_state, public.mat_pb_entries, public.mat_user_presence,
  public.mat_rank_history, public.mat_admin_members, public.mat_premium_name_access,
  public.mat_guest_deletion_requests, public.mat_guest_deletion_audit,
  public.mat_system_state, public.mat_leaderboard_snapshots,
  public.mat_member_promos, public.mat_promo_configs, public.mat_promo_redemptions,
  public.mat_activity_events, public.mat_exam_attempts, public.mat_reward_ledger,
  public.mat_friend_connections, public.mat_site_likes, public.mat_admin_audit,
  public.mat_idempotency_keys
to service_role;

grant usage, select on all sequences in schema public to service_role;

commit;
