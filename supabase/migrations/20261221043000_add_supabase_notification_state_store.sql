create table if not exists public.mat_user_notification_states (
  user_id text primary key,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint mat_user_notification_states_state_check check (jsonb_typeof(state)='object')
);
alter table public.mat_user_notification_states enable row level security;
revoke all on table public.mat_user_notification_states from public, anon, authenticated;
grant all on table public.mat_user_notification_states to service_role;
create index if not exists mat_user_notification_states_updated_at_idx
  on public.mat_user_notification_states(updated_at);
