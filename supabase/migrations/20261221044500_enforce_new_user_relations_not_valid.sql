-- Enforce identity relationships for all new/changed records while preserving
-- pre-existing orphan rows for a later identity reconciliation. NOT VALID skips
-- the historical scan but PostgreSQL still checks new inserts and updates.

create index if not exists mat_fk_activity_user_idx on public.mat_activity_events(user_id);
create index if not exists mat_fk_activity_recipient_idx on public.mat_activity_events(recipient_user_id);
create index if not exists mat_fk_admin_members_user_idx on public.mat_admin_members(user_id);
create index if not exists mat_fk_admin_audit_actor_idx on public.mat_admin_audit(actor_user_id);
create index if not exists mat_fk_admin_audit_target_idx on public.mat_admin_audit(target_user_id);
create index if not exists mat_fk_exam_user_idx on public.mat_exam_attempts(user_id);
create index if not exists mat_fk_reward_user_idx on public.mat_reward_ledger(user_id);
create index if not exists mat_fk_pb_user_idx on public.mat_pb_entries(user_id);
create index if not exists mat_fk_rank_user_idx on public.mat_rank_history(user_id);
create index if not exists mat_fk_friend_user_a_idx on public.mat_friend_connections(user_a);
create index if not exists mat_fk_friend_user_b_idx on public.mat_friend_connections(user_b);
create index if not exists mat_fk_friend_from_idx on public.mat_friend_connections(from_user_id);
create index if not exists mat_fk_friend_to_idx on public.mat_friend_connections(to_user_id);
create index if not exists mat_fk_guest_request_target_idx on public.mat_guest_deletion_requests(target_user_id);
create index if not exists mat_fk_guest_request_actor_idx on public.mat_guest_deletion_requests(requested_by);
create index if not exists mat_fk_guest_audit_target_idx on public.mat_guest_deletion_audit(target_user_id);
create index if not exists mat_fk_idempotency_user_idx on public.mat_idempotency_keys(user_id);
create index if not exists mat_fk_member_promo_user_idx on public.mat_member_promos(user_id);
create index if not exists mat_fk_premium_user_idx on public.mat_premium_name_access(user_id);
create index if not exists mat_fk_redemption_user_idx on public.mat_promo_redemptions(user_id);

do $fks$
begin
  if not exists(select 1 from pg_constraint where conname='mat_activity_events_user_id_fkey') then
    alter table public.mat_activity_events add constraint mat_activity_events_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_activity_events_recipient_user_id_fkey') then
    alter table public.mat_activity_events add constraint mat_activity_events_recipient_user_id_fkey foreign key(recipient_user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_admin_members_user_id_fkey') then
    alter table public.mat_admin_members add constraint mat_admin_members_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete set null not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_admin_audit_actor_user_id_fkey') then
    alter table public.mat_admin_audit add constraint mat_admin_audit_actor_user_id_fkey foreign key(actor_user_id) references public.mat_students(user_id) on delete set null not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_admin_audit_target_user_id_fkey') then
    alter table public.mat_admin_audit add constraint mat_admin_audit_target_user_id_fkey foreign key(target_user_id) references public.mat_students(user_id) on delete set null not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_exam_attempts_user_id_fkey') then
    alter table public.mat_exam_attempts add constraint mat_exam_attempts_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_reward_ledger_user_id_fkey') then
    alter table public.mat_reward_ledger add constraint mat_reward_ledger_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_pb_entries_user_id_fkey') then
    alter table public.mat_pb_entries add constraint mat_pb_entries_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_rank_history_user_id_fkey') then
    alter table public.mat_rank_history add constraint mat_rank_history_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_friend_connections_user_a_fkey') then
    alter table public.mat_friend_connections add constraint mat_friend_connections_user_a_fkey foreign key(user_a) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_friend_connections_user_b_fkey') then
    alter table public.mat_friend_connections add constraint mat_friend_connections_user_b_fkey foreign key(user_b) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_friend_connections_from_user_id_fkey') then
    alter table public.mat_friend_connections add constraint mat_friend_connections_from_user_id_fkey foreign key(from_user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_friend_connections_to_user_id_fkey') then
    alter table public.mat_friend_connections add constraint mat_friend_connections_to_user_id_fkey foreign key(to_user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_guest_deletion_requests_target_user_id_fkey') then
    alter table public.mat_guest_deletion_requests add constraint mat_guest_deletion_requests_target_user_id_fkey foreign key(target_user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_guest_deletion_requests_requested_by_fkey') then
    alter table public.mat_guest_deletion_requests add constraint mat_guest_deletion_requests_requested_by_fkey foreign key(requested_by) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_guest_deletion_audit_target_user_id_fkey') then
    alter table public.mat_guest_deletion_audit add constraint mat_guest_deletion_audit_target_user_id_fkey foreign key(target_user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_idempotency_keys_user_id_fkey') then
    alter table public.mat_idempotency_keys add constraint mat_idempotency_keys_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_member_promos_user_id_fkey') then
    alter table public.mat_member_promos add constraint mat_member_promos_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_premium_name_access_user_id_fkey') then
    alter table public.mat_premium_name_access add constraint mat_premium_name_access_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_promo_redemptions_user_id_fkey') then
    alter table public.mat_promo_redemptions add constraint mat_promo_redemptions_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_user_state_user_id_fkey') then
    alter table public.mat_user_state add constraint mat_user_state_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_user_presence_user_id_fkey') then
    alter table public.mat_user_presence add constraint mat_user_presence_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
  if not exists(select 1 from pg_constraint where conname='mat_user_notification_states_user_id_fkey') then
    alter table public.mat_user_notification_states add constraint mat_user_notification_states_user_id_fkey foreign key(user_id) references public.mat_students(user_id) on delete cascade not valid;
  end if;
end;
$fks$;
