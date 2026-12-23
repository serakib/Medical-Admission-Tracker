
create or replace function public.mat_get_leaderboard(
  p_period text default 'monthly'::text,
  p_user_ids text[] default null::text[],
  p_include_user_ids text[] default null::text[]
)
returns jsonb language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
with params as (
  select case when lower(coalesce(p_period,'monthly'))='weekly' then 'weekly' else 'monthly' end as period,
    (date_trunc('week',now() at time zone 'Asia/Dhaka') - interval '2 days')::date as week_start,
    date_trunc('month',now() at time zone 'Asia/Dhaka')::date as month_start
),
weekly as (
  select l.user_id,sum(greatest(0,coalesce(l.total_rp_delta,l.rp_delta)))::bigint as points
  from public.mat_reward_ledger l,params p
  where (l.created_at at time zone 'Asia/Dhaka')::date >= p.week_start group by l.user_id
),
monthly as (
  select l.user_id,sum(greatest(0,coalesce(l.total_rp_delta,l.rp_delta)))::bigint as points
  from public.mat_reward_ledger l,params p
  where (l.created_at at time zone 'Asia/Dhaka')::date >= p.month_start group by l.user_id
),
stats as (
  select user_id,count(*)::integer as matches,coalesce(sum(correct),0)::integer as correct,
    coalesce(sum(wrong),0)::integer as wrong from public.mat_exam_attempts group by user_id
),
base as (
  select s.*,coalesce(w.points,0)::bigint as weekly_rp,coalesce(m.points,0)::bigint as monthly_rp,
    coalesce(st.matches,0) as matches,coalesce(st.correct,0) as correct_count,coalesce(st.wrong,0) as wrong_count,
    case when (select period from params)='weekly' and coalesce(w.points,0)<=0 then 'Bronze V' else s.rank end as display_rank
  from public.mat_students s left join weekly w on w.user_id=s.user_id
  left join monthly m on m.user_id=s.user_id left join stats st on st.user_id=s.user_id
  where coalesce(cardinality(p_user_ids),0)=0 or s.user_id=any(p_user_ids)
),
ranked as (
  select b.*,row_number() over(order by
    case when (select period from params)='weekly' then b.weekly_rp else b.monthly_rp end desc,b.xp desc,b.name asc
  ) as position from base b
),
visible as (
  select r.* from ranked r where coalesce(cardinality(p_user_ids),0)>0
    or (coalesce(cardinality(p_include_user_ids),0)>0 and (r.position<=100 or r.user_id=any(p_include_user_ids)))
    or (coalesce(cardinality(p_include_user_ids),0)=0 and r.position<=100)
),
entries as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'userId',v.user_id,'playerId',v.user_id,'uid',v.user_id,
    'username',coalesce(nullif(v.name,''),'Medical Student'),'name',coalesce(nullif(v.name,''),'Medical Student'),
    'accountType',v.account_type,'lastActiveAt',v.last_seen_at,
    'isAdmin',coalesce((v.admin_metadata->>'isAdmin')::boolean,false),
    'isGoldName',coalesce((v.public_profile->>'isGoldName')::boolean,false),
    'showGoldName',coalesce((v.public_profile->>'showGoldName')::boolean,true),
    'college',v.college,'batch',v.batch,'avatar',v.avatar,'Avatar',v.avatar,
    'bio',case when coalesce((v.public_profile->>'showBio')::boolean,false) then coalesce(v.public_profile->>'bio','') else '' end,
    'address',case when coalesce((v.public_profile->>'showAddress')::boolean,false) then coalesce(v.public_profile->>'address','') else '' end,
    'showBio',coalesce((v.public_profile->>'showBio')::boolean,false),
    'showAddress',coalesce((v.public_profile->>'showAddress')::boolean,false),
    'xp',v.xp,'level',v.level,'rank',v.display_rank,'rankPoints',v.rp,'rp',v.rp,
    'totalRP',v.total_rp,'lifetimeRP',v.total_rp,'TotalRP',v.total_rp,
    'rankProgress',public.mat_rank_progress(v.rank,v.rp),'levelProgress',public.mat_level_progress(v.xp),
    'leaderboardRequiredRPMultiplier',case when (select period from params)='monthly' then 5 else 1 end,
    'monthlyRP',v.monthly_rp,'monthlyRankPoints',v.monthly_rp,
    'highestWeeklyRP',greatest(v.highest_weekly_rp,v.weekly_rp),
    'highestMonthlyRP',greatest(v.highest_monthly_rp,v.monthly_rp),
    'weeklyRP',v.weekly_rp,'weeklyRankPoints',v.weekly_rp,
    'rankScore',case when (select period from params)='weekly' then v.weekly_rp else v.monthly_rp end,
    'score',case when (select period from params)='weekly' then v.weekly_rp else v.monthly_rp end,
    'matches',v.matches,'completedExams',v.matches,'correctCount',v.correct_count,'wrongCount',v.wrong_count,
    'accuracy',case when v.correct_count+v.wrong_count>0 then round(v.correct_count::numeric/(v.correct_count+v.wrong_count)*100,1) else 0 end,
    'streak',v.streak,'highestStreak',greatest(v.streak,v.highest_streak),'position',v.position
  ) order by v.position),'[]'::jsonb) as rows from visible v
)
select jsonb_build_object(
  'success',true,'period',(select period from params),'scope',(select period from params),
  'weekly',(select period from params)='weekly','monthly',(select period from params)='monthly',
  'weekStart',(select week_start from params),'monthStart',(select month_start from params),
  'entries',(select rows from entries),'users',(select rows from entries),
  case when (select period from params)='weekly' then 'weeklyEntries' else 'monthlyEntries' end,(select rows from entries)
);
$function$;
