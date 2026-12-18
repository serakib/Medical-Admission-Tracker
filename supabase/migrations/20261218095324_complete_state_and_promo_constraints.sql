alter table public.mat_user_state
  add column if not exists last_error text;

-- The legacy profile workbook keeps one active member promo and one active
-- admin-only promo configuration per account.
create unique index if not exists mat_member_promos_one_active_kind_uidx
  on public.mat_member_promos (user_id, promo_kind)
  where active = true;
