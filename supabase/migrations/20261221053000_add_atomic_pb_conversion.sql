-- Atomic, idempotent manual PB conversion.
-- Manual conversion may consume permanent or still-pending PB; scheduled EXAM PB
-- settlement continues to convert matured EXAM entries to RP after two hours.

alter table public.mat_pb_entries
  drop constraint if exists mat_pb_entries_source_lifecycle_ck;
alter table public.mat_pb_entries
  add constraint mat_pb_entries_source_lifecycle_ck check (
    (source_type = 'EXAM' and converts_at is not null
      and lifecycle_status in ('PENDING_CONVERSION','CONVERTED','REVOKED'))
    or
    (source_type <> 'EXAM' and converts_at is null
      and lifecycle_status in ('PERMANENT','CONVERTED','REVOKED'))
  );

alter table public.mat_pb_entries
  drop constraint if exists mat_pb_entries_conversion_time_ck;
alter table public.mat_pb_entries
  add constraint mat_pb_entries_conversion_time_ck
  check (converted_at is null or converted_at >= earned_at);

comment on column public.mat_pb_entries.lifecycle_status is
'EXAM PB is pending until its two-hour maturity or a user-initiated manual conversion; non-EXAM PB is permanent until spent/revoked. CONVERTED records either kind of completed conversion.';

create or replace function public.mat_process_matured_exam_pb_for_user(
  p_user_id text,
  p_limit integer default 500
)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_student public.mat_students%rowtype;
  v_entry public.mat_pb_entries%rowtype;
  v_ranks text[] := array[
    'Bronze V','Bronze IV','Bronze III','Bronze II','Bronze I',
    'Silver V','Silver IV','Silver III','Silver II','Silver I',
    'Gold V','Gold IV','Gold III','Gold II','Gold I',
    'Platinum V','Platinum IV','Platinum III','Platinum II','Platinum I',
    'Emerald V','Emerald IV','Emerald III','Emerald II','Emerald I',
    'Diamond V','Diamond IV','Diamond III','Diamond II','Diamond I',
    'Master V','Master IV','Master III','Master II','Master I',
    'Grandmaster V','Grandmaster IV','Grandmaster III','Grandmaster II','Grandmaster I',
    'Legend V','Legend IV','Legend III','Legend II','Legend I',
    'Mythic V','Mythic IV','Mythic III','Mythic II','Mythic I','Immortal'
  ];
  v_now timestamptz := now();
  v_event_key text;
  v_rank_index integer;
  v_next_index integer;
  v_required bigint;
  v_rp_after bigint;
  v_total_after bigint;
  v_rank_after text;
  v_rank_before text;
  v_rp_before bigint;
  v_inserted integer;
  v_processed integer := 0;
  v_limit integer := greatest(1,least(500,coalesce(p_limit,500)));
begin
  if coalesce(trim(p_user_id),'') = '' then
    raise exception 'A verified user ID is required.';
  end if;

  -- Match exam submission ordering: account lock, student row, then PB entries.
  perform pg_advisory_xact_lock(hashtext(p_user_id));
  select * into v_student
  from public.mat_students
  where user_id = p_user_id
  for update;

  if not found then
    update public.mat_pb_entries
    set lifecycle_status = 'REVOKED',
        metadata = metadata || jsonb_build_object('conversionSkipped','student_profile_missing')
    where user_id = p_user_id
      and source_type = 'EXAM'
      and lifecycle_status = 'PENDING_CONVERSION'
      and converts_at <= v_now;
    return 0;
  end if;

  for v_entry in
    select *
    from public.mat_pb_entries
    where user_id = p_user_id
      and source_type = 'EXAM'
      and lifecycle_status = 'PENDING_CONVERSION'
      and converts_at <= v_now
    order by converts_at, created_at, entry_id
    limit v_limit
    for update skip locked
  loop
    v_event_key := 'pb-conversion:' || v_entry.entry_id::text;
    v_rank_before := coalesce(v_student.rank,'Bronze V');
    v_rp_before := coalesce(v_student.rp,0);
    v_rank_index := coalesce(array_position(v_ranks,v_rank_before)-1,0);
    v_rank_after := v_ranks[v_rank_index+1];
    v_rp_after := v_rp_before + round(v_entry.amount)::bigint;

    if v_rank_index < 50 then
      v_next_index := v_rank_index + 1;
      if (v_next_index/5) = (v_rank_index/5) then
        v_required := public.mat_rank_milestone_cap(v_next_index);
      else
        v_required := public.mat_rank_tier_cap(v_rank_index);
      end if;
      if v_required > 0 and v_rp_after >= v_required then
        v_rank_after := v_ranks[v_next_index+1];
        if (v_next_index/5) <> (v_rank_index/5) then
          v_rp_after := 0;
        else
          v_rp_after := v_required;
        end if;
      end if;
    end if;

    v_total_after := greatest(coalesce(v_student.total_rp,0),coalesce(v_student.rp,0))
      + round(v_entry.amount)::bigint;

    insert into public.mat_reward_ledger
      (user_id,event_key,event_type,xp_delta,rp_delta,total_rp_delta,pb_delta,rank_before,rank_after,metadata)
    values
      (v_entry.user_id,v_event_key,'PB_EXAM_CONVERSION',0,round(v_entry.amount)::bigint,
       round(v_entry.amount)::bigint,-v_entry.amount,v_student.rank,v_rank_after,
       jsonb_build_object('pbEntryId',v_entry.entry_id,'sourceEventKey',v_entry.source_event_key))
    on conflict (event_key) do nothing;
    get diagnostics v_inserted = row_count;

    if v_inserted = 1 then
      update public.mat_students
      set pb = greatest(0,pb-v_entry.amount),
          rp = v_rp_after,
          total_rp = v_total_after,
          rank = v_rank_after,
          pb_entries = (
            select coalesce(jsonb_agg(e.value order by e.ordinality),'[]'::jsonb)
            from jsonb_array_elements(coalesce(mat_students.pb_entries,'[]'::jsonb))
              with ordinality as e(value,ordinality)
            where case
              when coalesce(e.value->>'convertsAt','') ~ '^[0-9]+(\.[0-9]+)?$'
                then (e.value->>'convertsAt')::numeric > floor(extract(epoch from v_now)*1000)
              else true
            end
          ),
          updated_at = v_now
      where user_id = p_user_id
      returning * into v_student;

      if v_rank_after is distinct from v_rank_before then
        insert into public.mat_rank_history
          (user_id,event_key,reason,rank_before,rank_after,rp_before,rp_after,metadata)
        values
          (p_user_id,v_event_key,'PB_EXAM_CONVERSION',v_rank_before,v_rank_after,
           v_rp_before,v_rp_after,jsonb_build_object('pbEntryId',v_entry.entry_id))
        on conflict (event_key) do nothing;
      end if;
    end if;

    update public.mat_pb_entries
    set lifecycle_status = 'CONVERTED',
        converted_at = v_now,
        converted_to_reward_event_key = v_event_key
    where entry_id = v_entry.entry_id
      and lifecycle_status = 'PENDING_CONVERSION';

    v_processed := v_processed + 1;
  end loop;
  return v_processed;
end;
$function$;

create or replace function public.mat_process_matured_exam_pb()
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_user record;
  v_processed integer := 0;
  v_batch integer;
begin
  for v_user in
    select user_id
    from public.mat_pb_entries
    where source_type = 'EXAM'
      and lifecycle_status = 'PENDING_CONVERSION'
      and converts_at <= now()
    group by user_id
    order by min(converts_at), user_id
    limit 500
  loop
    exit when v_processed >= 500;
    v_batch := public.mat_process_matured_exam_pb_for_user(v_user.user_id,500-v_processed);
    v_processed := v_processed + v_batch;
  end loop;
  return v_processed;
end;
$function$;

create or replace function public.mat_convert_pb(
  p_user_id text,
  p_conversion_id text,
  p_amount bigint,
  p_kind text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_student public.mat_students%rowtype;
  v_entry public.mat_pb_entries%rowtype;
  v_existing public.mat_reward_ledger%rowtype;
  v_event_key text;
  v_source_event_key text;
  v_kind text := lower(coalesce(p_kind,''));
  v_amount bigint := coalesce(p_amount,0);
  v_promo_available numeric := 0;
  v_entries_available numeric := 0;
  v_promo_to_use numeric := 0;
  v_remaining numeric := 0;
  v_used numeric := 0;
  v_new_amount numeric := 0;
  v_exam_used numeric := 0;
  v_due_amount numeric := 0;
  v_expired_amount numeric := 0;
  v_batch integer := 0;
  v_batch_total integer := 0;
  v_attempt integer;
  v_consumed_sources jsonb := '[]'::jsonb;
  v_pb_entries_json jsonb := '[]'::jsonb;
  v_now timestamptz := now();
  v_xp_after bigint;
  v_rp_after bigint;
  v_total_after bigint;
  v_earned_xp bigint := 0;
  v_earned_rp bigint := 0;
  v_level_after integer;
  v_rank_before text;
  v_rank_after text;
  v_rank_index integer;
  v_next_index integer;
  v_required bigint;
  v_ranks text[] := array[
    'Bronze V','Bronze IV','Bronze III','Bronze II','Bronze I',
    'Silver V','Silver IV','Silver III','Silver II','Silver I',
    'Gold V','Gold IV','Gold III','Gold II','Gold I',
    'Platinum V','Platinum IV','Platinum III','Platinum II','Platinum I',
    'Emerald V','Emerald IV','Emerald III','Emerald II','Emerald I',
    'Diamond V','Diamond IV','Diamond III','Diamond II','Diamond I',
    'Master V','Master IV','Master III','Master II','Master I',
    'Grandmaster V','Grandmaster IV','Grandmaster III','Grandmaster II','Grandmaster I',
    'Legend V','Legend IV','Legend III','Legend II','Legend I',
    'Mythic V','Mythic IV','Mythic III','Mythic II','Mythic I','Immortal'
  ];
  v_promo_history jsonb;
  v_metadata jsonb;
begin
  if coalesce(trim(p_user_id),'') = '' then
    raise exception 'A verified user ID is required.';
  end if;
  if coalesce(trim(p_conversion_id),'') !~ '^[A-Za-z0-9_-]{8,100}$' then
    raise exception 'A valid conversionId is required for safe retries.';
  end if;
  if v_amount < 1 or v_amount > 1000000000 then
    raise exception 'PB amount must be a whole number between 1 and 1,000,000,000.';
  end if;
  if v_kind not in ('xp','rp') then
    raise exception 'Conversion target must be xp or rp.';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_user_id));
  v_event_key := 'pb-manual-conversion:' || md5(p_user_id || ':' || p_conversion_id);

  select * into v_existing
  from public.mat_reward_ledger
  where event_key = v_event_key;
  if found then
    return jsonb_build_object(
      'success',true,'duplicate',true,
      'convertedPB',coalesce((v_existing.metadata->>'convertedPB')::bigint,0),
      'kind',coalesce(v_existing.metadata->>'kind',v_kind),
      'earnedXP',coalesce((v_existing.metadata->>'earnedXP')::bigint,0),
      'earnedRP',coalesce((v_existing.metadata->>'earnedRP')::bigint,0),
      'expiredPBToRP',coalesce((v_existing.metadata->>'expiredPBToRP')::numeric,0)
    );
  end if;

  select coalesce(sum(amount),0) into v_due_amount
  from public.mat_pb_entries
  where user_id=p_user_id
    and source_type='EXAM'
    and lifecycle_status='PENDING_CONVERSION'
    and converts_at <= v_now;

  -- Settle this account's matured exam entries before any manual wallet conversion.
  for v_attempt in 1..10 loop
    v_batch := public.mat_process_matured_exam_pb_for_user(p_user_id,500);
    v_batch_total := v_batch_total + v_batch;
    exit when v_batch < 500;
  end loop;
  if v_batch = 500 then
    return jsonb_build_object('success',false,'error','There are too many matured PB entries to settle in one request. Retry shortly.');
  end if;
  v_expired_amount := v_due_amount;

  select * into v_student
  from public.mat_students
  where user_id=p_user_id
  for update;
  if not found then
    raise exception 'Student profile not found.';
  end if;

  select coalesce(sum(amount),0) into v_entries_available
  from public.mat_pb_entries
  where user_id=p_user_id
    and lifecycle_status in ('PENDING_CONVERSION','PERMANENT');
  select coalesce(sum(amount),0) into v_promo_available
  from public.mat_pb_entries
  where user_id=p_user_id
    and source_type='PROMO'
    and lifecycle_status='PERMANENT';

  if abs(coalesce(v_student.pb,0)-v_entries_available) > 0.0001 then
    raise exception 'PB wallet provenance does not match its source ledger; conversion was blocked to protect the balance.';
  end if;
  if abs(coalesce(v_student.promo_pb,0)-v_promo_available) > 0.0001 then
    raise exception 'Promo PB balance does not match its source ledger; conversion was blocked to protect the balance.';
  end if;
  if v_amount > coalesce(v_student.pb,0) then
    raise exception 'Not enough PB available. Exam-earned PB converts to RP after two hours; other PB remains permanent.';
  end if;

  v_promo_to_use := least(v_amount,coalesce(v_student.promo_pb,0));
  v_remaining := v_promo_to_use;

  -- Preserve the existing rule: permanent promo PB is spent before other PB.
  for v_entry in
    select * from public.mat_pb_entries
    where user_id=p_user_id and source_type='PROMO' and lifecycle_status='PERMANENT'
    order by earned_at,created_at,entry_id
    for update
  loop
    exit when v_remaining <= 0;
    v_used := least(v_entry.amount,v_remaining);
    v_remaining := v_remaining-v_used;
    v_new_amount := v_entry.amount-v_used;
    v_source_event_key := v_event_key || ':source:' || v_entry.entry_id::text;

    insert into public.mat_reward_ledger
      (user_id,event_key,event_type,xp_delta,rp_delta,total_rp_delta,pb_delta,rank_before,rank_after,metadata)
    values
      (p_user_id,v_source_event_key,'PB_CONVERSION_SOURCE',0,0,0,0,
       v_student.rank,v_student.rank,
       jsonb_build_object('conversionEventKey',v_event_key,'pbEntryId',v_entry.entry_id,
         'sourceEventKey',v_entry.source_event_key,'convertedAmount',v_used))
    on conflict(event_key) do nothing;

    update public.mat_pb_entries
    set amount=v_new_amount,
        lifecycle_status=case when v_new_amount=0 then 'CONVERTED' else lifecycle_status end,
        converted_at=case when v_new_amount=0 then v_now else null end,
        converted_to_reward_event_key=case when v_new_amount=0 then v_source_event_key else null end,
        metadata=metadata || jsonb_build_object(
          'originalAmount',case
            when coalesce(metadata->>'originalAmount','') ~ '^[0-9]+(\.[0-9]+)?$'
              then (metadata->>'originalAmount')::numeric
            else v_entry.amount
          end,
          'manualConversionHistory',
          (case when jsonb_typeof(metadata->'manualConversionHistory')='array'
            then metadata->'manualConversionHistory' else '[]'::jsonb end)
            || jsonb_build_array(jsonb_build_object('conversionId',p_conversion_id,
              'eventKey',v_event_key,'amount',v_used,'at',v_now))
        )
    where entry_id=v_entry.entry_id;

    v_consumed_sources := v_consumed_sources || jsonb_build_array(
      jsonb_build_object('entryId',v_entry.entry_id,'sourceType',v_entry.source_type,'amount',v_used));
  end loop;
  if v_remaining > 0 then
    raise exception 'Promo PB source rows could not be reconciled; conversion was rolled back.';
  end if;

  v_remaining := v_amount-v_promo_to_use;
  for v_entry in
    select * from public.mat_pb_entries
    where user_id=p_user_id and source_type<>'PROMO'
      and lifecycle_status in ('PENDING_CONVERSION','PERMANENT')
    order by earned_at,created_at,entry_id
    for update
  loop
    exit when v_remaining <= 0;
    v_used := least(v_entry.amount,v_remaining);
    v_remaining := v_remaining-v_used;
    v_new_amount := v_entry.amount-v_used;
    if v_entry.source_type='EXAM' then
      v_exam_used := v_exam_used+v_used;
    end if;
    v_source_event_key := v_event_key || ':source:' || v_entry.entry_id::text;

    insert into public.mat_reward_ledger
      (user_id,event_key,event_type,xp_delta,rp_delta,total_rp_delta,pb_delta,rank_before,rank_after,metadata)
    values
      (p_user_id,v_source_event_key,'PB_CONVERSION_SOURCE',0,0,0,0,
       v_student.rank,v_student.rank,
       jsonb_build_object('conversionEventKey',v_event_key,'pbEntryId',v_entry.entry_id,
         'sourceEventKey',v_entry.source_event_key,'convertedAmount',v_used))
    on conflict(event_key) do nothing;

    update public.mat_pb_entries
    set amount=v_new_amount,
        lifecycle_status=case when v_new_amount=0 then 'CONVERTED' else lifecycle_status end,
        converted_at=case when v_new_amount=0 then v_now else null end,
        converted_to_reward_event_key=case when v_new_amount=0 then v_source_event_key else null end,
        metadata=metadata || jsonb_build_object(
          'originalAmount',case
            when coalesce(metadata->>'originalAmount','') ~ '^[0-9]+(\.[0-9]+)?$'
              then (metadata->>'originalAmount')::numeric
            else v_entry.amount
          end,
          'manualConversionHistory',
          (case when jsonb_typeof(metadata->'manualConversionHistory')='array'
            then metadata->'manualConversionHistory' else '[]'::jsonb end)
            || jsonb_build_array(jsonb_build_object('conversionId',p_conversion_id,
              'eventKey',v_event_key,'amount',v_used,'at',v_now))
        )
    where entry_id=v_entry.entry_id;

    v_consumed_sources := v_consumed_sources || jsonb_build_array(
      jsonb_build_object('entryId',v_entry.entry_id,'sourceType',v_entry.source_type,'amount',v_used));
  end loop;
  if v_remaining > 0 then
    raise exception 'PB source rows could not be reconciled; conversion was rolled back.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'amount',amount,
    'earnedAt',floor(extract(epoch from earned_at)*1000)::bigint,
    'convertsAt',floor(extract(epoch from converts_at)*1000)::bigint
  ) order by earned_at,created_at,entry_id),'[]'::jsonb)
  into v_pb_entries_json
  from public.mat_pb_entries
  where user_id=p_user_id
    and source_type='EXAM'
    and lifecycle_status='PENDING_CONVERSION';

  v_earned_xp := case when v_kind='xp' then v_amount*2 else 0 end;
  v_earned_rp := case when v_kind='rp' then v_amount else 0 end;
  v_xp_after := coalesce(v_student.xp,0)+v_earned_xp;
  v_rp_after := coalesce(v_student.rp,0);
  v_total_after := coalesce(v_student.total_rp,0);
  v_rank_before := coalesce(v_student.rank,'Bronze V');
  v_rank_after := v_rank_before;

  if v_earned_rp > 0 then
    v_rp_after := v_rp_after+v_earned_rp;
    v_total_after := greatest(coalesce(v_student.total_rp,0),coalesce(v_student.rp,0))+v_earned_rp;
    v_rank_index := coalesce(array_position(v_ranks,v_rank_before)-1,0);
    if v_rank_index < 50 then
      v_next_index := v_rank_index+1;
      if (v_next_index/5)=(v_rank_index/5) then
        v_required := public.mat_rank_milestone_cap(v_next_index);
      else
        v_required := public.mat_rank_tier_cap(v_rank_index);
      end if;
      if v_required>0 and v_rp_after>=v_required then
        v_rank_after := v_ranks[v_next_index+1];
        if (v_next_index/5)<>(v_rank_index/5) then
          v_rp_after := 0;
        else
          v_rp_after := v_required;
        end if;
      end if;
    end if;
  end if;

  v_level_after := (public.mat_level_progress(v_xp_after)->>'level')::integer;
  v_metadata := jsonb_build_object(
    'conversionId',p_conversion_id,'convertedPB',v_amount,'kind',v_kind,
    'earnedXP',v_earned_xp,'earnedRP',v_earned_rp,
    'expiredPBToRP',v_expired_amount,'promoPBUsed',v_promo_to_use,
    'examPBUsed',v_exam_used,'sources',v_consumed_sources
  );

  insert into public.mat_reward_ledger
    (user_id,event_key,event_type,xp_delta,rp_delta,total_rp_delta,pb_delta,rank_before,rank_after,metadata)
  values
    (p_user_id,v_event_key,'PB_MANUAL_CONVERSION',v_earned_xp,v_earned_rp,v_earned_rp,
     -v_amount,v_rank_before,v_rank_after,v_metadata);

  update public.mat_students
  set pb=greatest(0,pb-v_amount),
      promo_pb=greatest(0,promo_pb-v_promo_to_use),
      pb_entries=v_pb_entries_json,
      xp=v_xp_after,
      level=v_level_after,
      rp=v_rp_after,
      total_rp=v_total_after,
      rank=v_rank_after,
      last_seen_at=v_now,
      updated_at=v_now
  where user_id=p_user_id;

  if v_rank_after is distinct from v_rank_before then
    insert into public.mat_rank_history
      (user_id,event_key,reason,rank_before,rank_after,rp_before,rp_after,metadata)
    values
      (p_user_id,v_event_key,'PB_MANUAL_CONVERSION',v_rank_before,v_rank_after,
       coalesce(v_student.rp,0),v_rp_after,
       jsonb_build_object('conversionId',p_conversion_id,'convertedPB',v_amount,'earnedRP',v_earned_rp))
    on conflict(event_key) do nothing;
  end if;

  return jsonb_build_object(
    'success',true,'duplicate',false,'convertedPB',v_amount,'kind',v_kind,
    'earnedXP',v_earned_xp,'earnedRP',v_earned_rp,
    'expiredPBToRP',v_expired_amount,'userId',p_user_id
  );
end;
$function$;

revoke all on function public.mat_process_matured_exam_pb_for_user(text,integer) from public,anon,authenticated;
grant execute on function public.mat_process_matured_exam_pb_for_user(text,integer) to service_role;
revoke all on function public.mat_process_matured_exam_pb() from public,anon,authenticated;
grant execute on function public.mat_process_matured_exam_pb() to service_role;
revoke all on function public.mat_convert_pb(text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.mat_convert_pb(text,text,bigint,text) to service_role;
