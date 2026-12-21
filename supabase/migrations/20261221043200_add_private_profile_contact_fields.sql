alter table public.mat_students
  add column if not exists mobile text not null default '',
  add column if not exists blood_group text not null default '';
