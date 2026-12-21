alter table public.mat_students
  add column if not exists promo_pb numeric not null default 0;

create or replace function public.mat_redeem_promo_atomic(
  p_user_id text,p_code_hash text,p_redemption_key text,p_promo_type text,
  p_period_key text,p_limit_period text,p_limit_window text,p_limit_count integer,
  p_reward_pb numeric,p_code text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_student public.mat_students%rowtype;
  v_count integer;
  v_now timestamptz := now();
  v_event_key text;
begin
  if coalesce(trim(p_user_id),'')='' or coalesce(trim(p_code_hash),'')='' or coalesce(trim(p_redemption_key),'')='' then
    raise exception 'Invalid promo redemption identity.';
  end if;
  if p_reward_pb is null or p_reward_pb <= 0 or p_reward_pb > 100000000 then
    raise exception 'Promo reward must be between 1 and 100,000,000 PB.';
  end if;
  if upper(coalesce(p_limit_period,'')) not in ('DAILY','WEEKLY','MONTHLY','UNLIMITED') then
    raise exception 'Invalid promo limit period.';
  end if;
  if coalesce(trim(p_limit_window),'')='' then raise exception 'Promo limit window is required.'; end if;
  perform pg_advisory_xact_lock(hashtext(p_user_id),hashtext(p_code_hash));
  select * into v_student from public.mat_students where user_id=p_user_id for update;
  if not found then raise exception 'Student profile not found.'; end if;
  if coalesce(p_limit_count,0)>0 then
    select count(*) into v_count from public.mat_promo_redemptions
    where user_id=p_user_id and promo_code_hash=p_code_hash and limit_window=p_limit_window;
    if v_count >= p_limit_count then raise exception 'Promo redemption limit reached for this period.'; end if;
  end if;
  v_event_key := 'promo:'||p_redemption_key;
  insert into public.mat_promo_redemptions
    (user_id,promo_code_hash,redemption_key,reward,promo_type,period_key,limit_period,limit_window,reward_pb,redeemed_at)
  values
    (p_user_id,p_code_hash,p_redemption_key,
     jsonb_build_object('rewardPB',p_reward_pb,'code',p_code,'promoType',p_promo_type),
     p_promo_type,p_period_key,upper(p_limit_period),p_limit_window,p_reward_pb,v_now);
  update public.mat_students
  set pb=coalesce(pb,0)+p_reward_pb,promo_pb=coalesce(promo_pb,0)+p_reward_pb,updated_at=v_now
  where user_id=p_user_id returning * into v_student;
  update public.mat_user_state set promo_pb=coalesce(promo_pb,0)+p_reward_pb,updated_at=v_now where user_id=p_user_id;
  insert into public.mat_pb_entries
    (user_id,source_event_key,source_type,source_reference,amount,lifecycle_status,earned_at,converts_at,metadata)
  values
    (p_user_id,v_event_key,'PROMO',p_redemption_key,p_reward_pb,'PERMANENT',v_now,null,
     jsonb_build_object('promoCodeHash',p_code_hash,'promoType',p_promo_type,'periodKey',p_period_key));
  insert into public.mat_reward_ledger
    (user_id,event_key,event_type,xp_delta,rp_delta,total_rp_delta,pb_delta,rank_before,rank_after,metadata)
  values
    (p_user_id,v_event_key,'PROMO_REDEMPTION',0,0,0,p_reward_pb,v_student.rank,v_student.rank,
     jsonb_build_object('promoCodeHash',p_code_hash,'promoType',p_promo_type,'periodKey',p_period_key));
  return jsonb_build_object('success',true,'rewardPB',p_reward_pb,'promoPB',v_student.promo_pb,'pb',v_student.pb,'redemptionKey',p_redemption_key);
end;
$function$;
revoke all on function public.mat_redeem_promo_atomic(text,text,text,text,text,text,text,integer,numeric,text) from public, anon, authenticated;
grant execute on function public.mat_redeem_promo_atomic(text,text,text,text,text,text,text,integer,numeric,text) to service_role;
