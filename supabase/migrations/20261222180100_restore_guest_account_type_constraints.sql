-- Run only as part of a reviewed Guest Mode reactivation.
-- This reverses the production-only registered-account constraint while preserving all rows.
alter table public.mat_students
  drop constraint if exists mat_students_account_type_check;
alter table public.mat_students
  add constraint mat_students_account_type_check
  check (account_type = any (array['REGISTERED'::text, 'GUEST'::text]));

alter table public.mat_user_state
  drop constraint if exists mat_user_state_account_type_check;
alter table public.mat_user_state
  add constraint mat_user_state_account_type_check
  check (account_type = any (array['REGISTERED'::text, 'GUEST'::text]));
