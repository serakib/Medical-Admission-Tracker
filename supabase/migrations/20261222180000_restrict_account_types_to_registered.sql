-- Production MAT accounts are registered-only. The Guest implementation is preserved in
-- guest-mode-archive; this constraint prevents alternate API paths from creating Guest rows.
alter table public.mat_students
  drop constraint if exists mat_students_account_type_check;
alter table public.mat_students
  add constraint mat_students_account_type_check
  check (account_type = 'REGISTERED');

alter table public.mat_user_state
  drop constraint if exists mat_user_state_account_type_check;
alter table public.mat_user_state
  add constraint mat_user_state_account_type_check
  check (account_type = 'REGISTERED');
