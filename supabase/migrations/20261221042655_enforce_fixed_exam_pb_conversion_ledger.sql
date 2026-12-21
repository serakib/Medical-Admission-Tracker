-- Fixed two-hour exam PB conversion with normalized provenance and scheduled settlement.
-- Existing PB balances and historical rows are intentionally not rewritten here.

CREATE OR REPLACE FUNCTION public.mat_submit_exam(p_user_id text, p_attempt_id text, p_exam_mode text, p_subject text, p_exam_year text, p_time_used_seconds integer, p_total integer, p_correct integer, p_wrong integer, p_question_ids jsonb DEFAULT '[]'::jsonb, p_source_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_existing public.mat_exam_attempts%rowtype;
  v_student public.mat_students%rowtype;
  v_ranks text[] := array[
    'Bronze V','Bronze IV','Bronze III','Bronze II','Bronze I','Silver V','Silver IV','Silver III','Silver II','Silver I',
    'Gold V','Gold IV','Gold III','Gold II','Gold I','Platinum V','Platinum IV','Platinum III','Platinum II','Platinum I',
    'Emerald V','Emerald IV','Emerald III','Emerald II','Emerald I','Diamond V','Diamond IV','Diamond III','Diamond II','Diamond I',
    'Master V','Master IV','Master III','Master II','Master I','Grandmaster V','Grandmaster IV','Grandmaster III','Grandmaster II','Grandmaster I',
    'Legend V','Legend IV','Legend III','Legend II','Legend I','Mythic V','Mythic IV','Mythic III','Mythic II','Mythic I','Immortal'
  ];
  v_rank_index integer; v_next_index integer; v_tier_start integer;
  v_required numeric := 0; v_cost numeric; v_step integer; v_cost_step integer;
  v_score numeric; v_xp bigint; v_rp bigint; v_pb numeric := 0;
  v_weighted numeric := 0; v_previous numeric; v_limit numeric; v_multiplier integer;
  v_level integer := 1; v_level_xp numeric; v_xp_left numeric;
  v_entries jsonb; v_expiry jsonb; v_expiry_enabled boolean;
  v_expiry_value integer; v_expiry_unit text; v_expiry_at timestamptz;
  v_rank_before text; v_rank_after text; v_rank_rp bigint; v_total_rp bigint; v_user jsonb;
begin
  if coalesce(trim(p_user_id),'') = '' or coalesce(trim(p_attempt_id),'') = '' then raise exception 'Authenticated user and unique attemptId are required.'; end if;
  if p_total is null or p_total < 1 or p_total > 1000 then raise exception 'totalQuestions must be between 1 and 1000.'; end if;
  if coalesce(p_correct,0) < 0 or coalesce(p_wrong,0) < 0 or p_correct + p_wrong > p_total then raise exception 'Correct and wrong counts are invalid.'; end if;
  perform pg_advisory_xact_lock(hashtext(p_user_id));
  select * into v_existing from public.mat_exam_attempts where attempt_id=p_attempt_id;
  if found then
    if v_existing.user_id <> p_user_id then raise exception 'This attempt ID is already linked to another user.'; end if;
    select * into v_student from public.mat_students where user_id=p_user_id;
    return jsonb_build_object('success',true,'duplicate',true,'attemptId',p_attempt_id,
      'xpGained',v_existing.xp_earned,'rankPointsDelta',v_existing.rp_earned,'pbGained',v_existing.pb_earned,
      'user',jsonb_build_object('userId',v_student.user_id,'uid',v_student.user_id,'name',v_student.name,
        'accountType',v_student.account_type,'xp',v_student.xp,'level',v_student.level,'rank',v_student.rank,
        'rp',v_student.rp,'rankPoints',v_student.rp,'totalRP',v_student.total_rp,'pb',v_student.pb));
  end if;
  select * into v_student from public.mat_students where user_id=p_user_id for update;
  if not found then raise exception 'Student profile not found.'; end if;
  v_score := greatest(0,p_correct-(p_wrong*0.25));
  v_xp := greatest(0,round(v_score*8)); v_rp := greatest(0,round(v_score*5));
  if p_total >= 30 then
    v_previous := p_total*0.40;
    for v_step in 1..5 loop
      v_limit := p_total * case v_step when 1 then 0.50 when 2 then 0.60 when 3 then 0.70 when 4 then 0.79 else 1.00 end;
      v_multiplier := v_step+1;
      v_weighted := v_weighted + greatest(0,least(v_score,v_limit)-v_previous)*v_multiplier;
      v_previous := v_limit;
    end loop;
    v_pb := round(v_weighted);
  end if;
  v_rank_index := coalesce(array_position(v_ranks,coalesce(v_student.rank,'Bronze V'))-1,0);
  v_rank_before := v_ranks[v_rank_index+1]; v_rank_after := v_rank_before; v_rank_rp := v_student.rp+v_rp;
  if v_rank_index < array_length(v_ranks,1)-1 then
    v_tier_start := (v_rank_index/5)*5; v_next_index := v_rank_index+1; v_required := 0;
    if (v_next_index/5)=(v_rank_index/5) then
      for v_step in v_tier_start..(v_next_index-1) loop
        v_cost := 500;
        for v_cost_step in 1..v_step loop
          v_cost := greatest(5,round((500+v_cost*0.2)/5)*5);
        end loop;
        v_required := v_required+v_cost;
      end loop;
    else
      for v_step in v_tier_start..least(v_tier_start+4,array_length(v_ranks,1)-1) loop
        v_cost := 500;
        for v_cost_step in 1..v_step loop
          v_cost := greatest(5,round((500+v_cost*0.2)/5)*5);
        end loop;
        v_required := v_required+v_cost;
      end loop;
    end if;
    if v_required>0 and v_rank_rp>=v_required then
      v_rank_index := v_next_index; v_rank_after := v_ranks[v_rank_index+1];
      if (v_rank_index/5)<>(v_tier_start/5) then v_rank_rp := 0; else v_rank_rp := v_required; end if;
    end if;
  end if;
  v_total_rp := greatest(v_student.total_rp,v_student.rp)+v_rp;
  v_xp_left := v_student.xp+v_xp;
  while v_level<100000 loop
    v_level_xp := round(150+18*v_level+4.5*power(v_level::numeric,1.5));
    exit when v_xp_left<v_level_xp;
    v_xp_left := v_xp_left-v_level_xp; v_level := v_level+1;
  end loop;
  v_entries := coalesce(v_student.pb_entries,'[]'::jsonb); v_expiry := coalesce(v_student.pb_settings,'{}'::jsonb);
  -- Exam-earned PB always converts after two hours; user expiry settings are ignored.
  v_expiry_enabled := true;
  v_expiry_value := 2;
  v_expiry_unit := 'hour';
  if v_pb>0 then
    v_expiry_at := now() + interval '2 hours';
    v_entries := v_entries || jsonb_build_array(jsonb_build_object('amount',v_pb,
      'earnedAt',floor(extract(epoch from now())*1000),
      'convertsAt',case when v_expiry_at is null then 0 else floor(extract(epoch from v_expiry_at)*1000) end));
  end if;
  insert into public.mat_exam_attempts(attempt_id,user_id,exam_mode,subject,exam_year,time_used_seconds,total_questions,
    correct,wrong,score,xp_earned,rp_earned,pb_earned,rank_before,rank_after,question_ids,reward_status,source_payload)
  values(p_attempt_id,p_user_id,coalesce(nullif(p_exam_mode,''),'Exam'),coalesce(p_subject,''),p_exam_year,
    greatest(0,coalesce(p_time_used_seconds,0)),p_total,p_correct,p_wrong,v_score,v_xp,v_rp,v_pb,
    v_rank_before,v_rank_after,case when jsonb_typeof(p_question_ids)='array' then p_question_ids else '[]'::jsonb end,
    'committed',coalesce(p_source_payload,'{}'::jsonb));
  update public.mat_students set xp=xp+v_xp,rp=v_rank_rp,total_rp=v_total_rp,pb=pb+v_pb,pb_entries=v_entries,
    rank=v_rank_after,level=v_level,last_seen_at=now(),updated_at=now() where user_id=p_user_id returning * into v_student;
  insert into public.mat_reward_ledger(user_id,event_key,event_type,xp_delta,rp_delta,total_rp_delta,pb_delta,rank_before,rank_after,metadata)
  values(p_user_id,'exam:'||p_attempt_id,'exam',v_xp,v_rp,v_rp,v_pb,v_rank_before,v_rank_after,
    jsonb_build_object('attemptId',p_attempt_id,'score',v_score,'total',p_total)) on conflict(event_key) do nothing;
  v_user := jsonb_build_object('userId',v_student.user_id,'uid',v_student.user_id,'playerId',v_student.user_id,
    'name',v_student.name,'username',v_student.name,'accountType',v_student.account_type,'email',v_student.email,
    'college',v_student.college,'batch',v_student.batch,'avatar',v_student.avatar,'xp',v_student.xp,
    'level',v_student.level,'rank',v_student.rank,'rp',v_student.rp,'rankPoints',v_student.rp,
    'totalRP',v_student.total_rp,'lifetimeRP',v_student.total_rp,'pb',v_student.pb,'pendingPB',v_student.pb,
    'streak',v_student.streak,'highestStreak',v_student.highest_streak);
  return jsonb_build_object('success',true,'duplicate',false,'attemptId',p_attempt_id,'xpGained',v_xp,
    'rankPointsDelta',v_rp,'pbGained',v_pb,'rankChanged',v_rank_before<>v_rank_after,
    'rankBefore',v_rank_before,'rankAfter',v_rank_after,'totalRP',v_student.total_rp,'user',v_user,
    'message','Medical exam reward saved.');
end;
$function$;

CREATE OR REPLACE FUNCTION public.mat_record_exam_pb_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if coalesce(new.pb_earned,0) > 0 then
    insert into public.mat_pb_entries
      (user_id,source_event_key,source_type,source_reference,amount,lifecycle_status,earned_at,converts_at,metadata)
    values
      (new.user_id,'exam:'||new.attempt_id,'EXAM',new.attempt_id,new.pb_earned,
       'PENDING_CONVERSION',new.submitted_at,new.submitted_at+interval '2 hours',
       jsonb_build_object('examMode',new.exam_mode,'subject',new.subject,'examYear',new.exam_year))
    on conflict (source_event_key) do nothing;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.mat_process_matured_exam_pb()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_entry public.mat_pb_entries%rowtype;
  v_student public.mat_students%rowtype;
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
  v_inserted integer;
  v_processed integer := 0;
begin
  for v_entry in
    select * from public.mat_pb_entries
    where source_type='EXAM'
      and lifecycle_status='PENDING_CONVERSION'
      and converts_at <= v_now
    order by converts_at,created_at
    limit 500
    for update skip locked
  loop
    select * into v_student
    from public.mat_students
    where user_id=v_entry.user_id
    for update;

    if not found then
      update public.mat_pb_entries
      set lifecycle_status='REVOKED',
          metadata=metadata||jsonb_build_object('conversionSkipped','student_profile_missing')
      where entry_id=v_entry.entry_id;
      continue;
    end if;

    v_event_key := 'pb-conversion:'||v_entry.entry_id::text;
    v_rank_index := coalesce(array_position(v_ranks,coalesce(v_student.rank,'Bronze V'))-1,0);
    v_rank_after := v_ranks[v_rank_index+1];
    v_rp_after := coalesce(v_student.rp,0)+round(v_entry.amount)::bigint;

    if v_rank_index < 50 then
      v_next_index := v_rank_index+1;
      if (v_next_index/5)=(v_rank_index/5) then
        v_required := public.mat_rank_milestone_cap(v_next_index);
      else
        v_required := public.mat_rank_tier_cap(v_rank_index);
      end if;
      if v_required > 0 and v_rp_after >= v_required then
        v_rank_after := v_ranks[v_next_index+1];
        if (v_next_index/5)<>(v_rank_index/5) then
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
      set pb=greatest(0,pb-v_entry.amount),
          rp=v_rp_after,
          total_rp=v_total_after,
          rank=v_rank_after,
          pb_entries=(
            select coalesce(jsonb_agg(e.value order by e.ordinality),'[]'::jsonb)
            from jsonb_array_elements(coalesce(mat_students.pb_entries,'[]'::jsonb))
              with ordinality as e(value,ordinality)
            where case
              when coalesce(e.value->>'convertsAt','') ~ '^[0-9]+(\\.[0-9]+)?$'
                then (e.value->>'convertsAt')::numeric > floor(extract(epoch from v_now)*1000)
              else true
            end
          ),
          updated_at=v_now
      where user_id=v_entry.user_id;

      if v_rank_after is distinct from v_student.rank then
        insert into public.mat_rank_history
          (user_id,event_key,reason,rank_before,rank_after,rp_before,rp_after,metadata)
        values
          (v_entry.user_id,v_event_key,'PB_EXAM_CONVERSION',v_student.rank,v_rank_after,
           coalesce(v_student.rp,0),v_rp_after,jsonb_build_object('pbEntryId',v_entry.entry_id))
        on conflict (event_key) do nothing;
      end if;
    end if;

    update public.mat_pb_entries
    set lifecycle_status='CONVERTED',
        converted_at=v_now,
        converted_to_reward_event_key=v_event_key
    where entry_id=v_entry.entry_id
      and lifecycle_status='PENDING_CONVERSION';

    v_processed := v_processed+1;
  end loop;
  return v_processed;
end;
$function$;

drop trigger if exists mat_exam_attempt_pb_entry on public.mat_exam_attempts;
create trigger mat_exam_attempt_pb_entry
after insert on public.mat_exam_attempts
for each row execute function public.mat_record_exam_pb_entry();

revoke all on function public.mat_submit_exam(text,text,text,text,text,integer,integer,integer,integer,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.mat_submit_exam(text,text,text,text,text,integer,integer,integer,integer,jsonb,jsonb) to service_role;

revoke all on function public.mat_record_exam_pb_entry() from public, anon, authenticated;
revoke all on function public.mat_process_matured_exam_pb() from public, anon, authenticated;
grant execute on function public.mat_process_matured_exam_pb() to service_role;

do $schedule$
begin
  if not exists (select 1 from cron.job where jobname='mat-process-matured-exam-pb') then
    perform cron.schedule('mat-process-matured-exam-pb','* * * * *',
      'select public.mat_process_matured_exam_pb();');
  end if;
end;
$schedule$;
