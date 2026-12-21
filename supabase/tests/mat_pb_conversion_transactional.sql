-- Run with a privileged SQL session after migrations are applied.
-- Every synthetic profile, PB source and reward-ledger row is rolled back by
-- the deliberate sentinel exception; this test never touches existing users.

do $test$
declare
  v_user1 text := 'mat-pb-test-' || replace(gen_random_uuid()::text,'-','');
  v_user2 text := 'mat-pb-test-' || replace(gen_random_uuid()::text,'-','');
  v_user3 text := 'mat-pb-test-' || replace(gen_random_uuid()::text,'-','');
  v_result jsonb;
  v_student public.mat_students%rowtype;
  v_entry public.mat_pb_entries%rowtype;
  v_exam_earned timestamptz;
begin
  begin
    -- Permanent Promo PB is consumed first and PB -> XP is idempotent.
    insert into public.mat_students(user_id,account_type,name,college,batch,avatar,pb,promo_pb)
    values(v_user1,'GUEST','PB Test One','Test College','2026','',100,100);
    insert into public.mat_pb_entries(user_id,source_event_key,source_type,amount,lifecycle_status,earned_at,metadata)
    values(v_user1,'test-promo:'||v_user1,'PROMO',100,'PERMANENT',now(),jsonb_build_object('test',true));

    v_result := public.mat_convert_pb(v_user1,'test-conversion-001',50,'xp');
    if coalesce((v_result->>'success')::boolean,false) is not true or (v_result->>'earnedXP')::bigint <> 100 then
      raise exception 'PB to XP conversion returned an invalid result: %',v_result;
    end if;
    v_result := public.mat_convert_pb(v_user1,'test-conversion-001',50,'xp');
    if coalesce((v_result->>'duplicate')::boolean,false) is not true then
      raise exception 'PB conversion retry was not idempotent: %',v_result;
    end if;
    select * into v_student from public.mat_students where user_id=v_user1;
    if v_student.pb <> 50 or v_student.promo_pb <> 50 or v_student.xp <> 100 then
      raise exception 'PB to XP wallet assertion failed.';
    end if;

    -- Finish the remaining Promo PB as RP and retain positive converted-source history.
    v_result := public.mat_convert_pb(v_user1,'test-conversion-002',50,'rp');
    select * into v_student from public.mat_students where user_id=v_user1;
    if coalesce((v_result->>'success')::boolean,false) is not true
      or v_student.pb <> 0 or v_student.promo_pb <> 0
      or v_student.rp <> 50 or v_student.total_rp <> 50 then
      raise exception 'PB to RP wallet assertion failed.';
    end if;
    select * into v_entry from public.mat_pb_entries
      where user_id=v_user1 and source_event_key='test-promo:'||v_user1;
    if v_entry.lifecycle_status <> 'CONVERTED' or v_entry.converted_to_reward_event_key is null or v_entry.amount <= 0 then
      raise exception 'Permanent promo PB provenance was not preserved as a converted source.';
    end if;

    -- A student can manually convert pending EXAM PB before its two-hour maturity.
    insert into public.mat_students(user_id,account_type,name,college,batch,avatar,pb,promo_pb)
    values(v_user2,'GUEST','PB Test Two','Test College','2026','',10,0);
    v_exam_earned := now()-interval '30 minutes';
    insert into public.mat_pb_entries(user_id,source_event_key,source_type,source_reference,amount,lifecycle_status,earned_at,converts_at,metadata)
    values(v_user2,'test-exam-early:'||v_user2,'EXAM','test-early',10,'PENDING_CONVERSION',
      v_exam_earned,v_exam_earned+interval '2 hours',jsonb_build_object('test',true));
    v_result := public.mat_convert_pb(v_user2,'test-conversion-003',10,'rp');
    select * into v_student from public.mat_students where user_id=v_user2;
    select * into v_entry from public.mat_pb_entries where user_id=v_user2;
    if coalesce((v_result->>'success')::boolean,false) is not true
      or v_student.pb <> 0 or v_student.rp <> 10
      or v_entry.lifecycle_status <> 'CONVERTED'
      or v_entry.converted_at >= v_entry.converts_at then
      raise exception 'Manual early exam-PB conversion assertion failed.';
    end if;

    -- Matured EXAM PB is settled to RP before a manual conversion can spend Promo PB.
    insert into public.mat_students(user_id,account_type,name,college,batch,avatar,pb,promo_pb)
    values(v_user3,'GUEST','PB Test Three','Test College','2026','',30,10);
    insert into public.mat_pb_entries(user_id,source_event_key,source_type,amount,lifecycle_status,earned_at,metadata)
    values(v_user3,'test-promo-mature:'||v_user3,'PROMO',10,'PERMANENT',now(),jsonb_build_object('test',true));
    v_exam_earned := now()-interval '3 hours';
    insert into public.mat_pb_entries(user_id,source_event_key,source_type,source_reference,amount,lifecycle_status,earned_at,converts_at,metadata)
    values(v_user3,'test-exam-mature:'||v_user3,'EXAM','test-mature',20,'PENDING_CONVERSION',
      v_exam_earned,v_exam_earned+interval '2 hours',jsonb_build_object('test',true));
    v_result := public.mat_convert_pb(v_user3,'test-conversion-004',10,'xp');
    select * into v_student from public.mat_students where user_id=v_user3;
    if coalesce((v_result->>'success')::boolean,false) is not true
      or (v_result->>'expiredPBToRP')::numeric <> 20
      or v_student.pb <> 0 or v_student.promo_pb <> 0
      or v_student.xp <> 20 or v_student.rp <> 20 or v_student.total_rp <> 20 then
      raise exception 'Matured EXAM PB settlement before manual conversion failed: %',v_result;
    end if;

    raise exception 'MAT_PB_CONVERSION_ROLLBACK_SENTINEL';
  exception when others then
    if sqlerrm <> 'MAT_PB_CONVERSION_ROLLBACK_SENTINEL' then
      raise;
    end if;
  end;

  if exists(select 1 from public.mat_students where user_id in (v_user1,v_user2,v_user3))
    or exists(select 1 from public.mat_pb_entries where user_id in (v_user1,v_user2,v_user3))
    or exists(select 1 from public.mat_reward_ledger where user_id in (v_user1,v_user2,v_user3)) then
    raise exception 'PB conversion rollback test left test data behind.';
  end if;
  raise notice 'MAT PB conversion transactional tests passed; all synthetic data rolled back.';
end;
$test$;
