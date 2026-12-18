-- Enforce the user's PB lifecycle rule at the database boundary.
-- Exam PB becomes eligible exactly two hours after it was earned; non-exam PB
-- must not have a conversion timestamp and remains permanent.
alter table public.mat_pb_entries
  add constraint mat_pb_entries_exam_delay_ck
  check (
    (source_type = 'EXAM' and converts_at = earned_at + interval '2 hours')
    or
    (source_type <> 'EXAM' and converts_at is null)
  );

alter table public.mat_pb_entries
  add constraint mat_pb_entries_conversion_time_ck
  check (
    converted_at is null
    or (converts_at is not null and converted_at >= converts_at)
  );

create unique index if not exists mat_pb_entries_converted_event_uidx
  on public.mat_pb_entries (converted_to_reward_event_key)
  where converted_to_reward_event_key is not null;
