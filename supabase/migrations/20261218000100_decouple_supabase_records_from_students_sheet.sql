-- Student identity/profile data remains in the Google Drive Students sheet.
-- Keep Supabase transactional tables independent from mat_students so non-profile
-- records can be stored here without copying student profiles into Supabase.

ALTER TABLE public.mat_exam_attempts DROP CONSTRAINT IF EXISTS mat_exam_attempts_user_id_fkey;
ALTER TABLE public.mat_reward_ledger DROP CONSTRAINT IF EXISTS mat_reward_ledger_user_id_fkey;
ALTER TABLE public.mat_activity_events DROP CONSTRAINT IF EXISTS mat_activity_events_user_id_fkey;
ALTER TABLE public.mat_friend_connections DROP CONSTRAINT IF EXISTS mat_friend_connections_from_user_id_fkey;
ALTER TABLE public.mat_friend_connections DROP CONSTRAINT IF EXISTS mat_friend_connections_user_a_fkey;
ALTER TABLE public.mat_friend_connections DROP CONSTRAINT IF EXISTS mat_friend_connections_user_b_fkey;
ALTER TABLE public.mat_friend_connections DROP CONSTRAINT IF EXISTS mat_friend_connections_to_user_id_fkey;
ALTER TABLE public.mat_member_promos DROP CONSTRAINT IF EXISTS mat_member_promos_user_id_fkey;
ALTER TABLE public.mat_promo_redemptions DROP CONSTRAINT IF EXISTS mat_promo_redemptions_user_id_fkey;
