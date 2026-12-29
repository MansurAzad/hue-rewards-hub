-- CARTIVA MART — admin/SEO hardening (fix worker 3), 2026-12-29.
-- Idempotent: safe to re-run. Additive only; commission rules untouched.
--
-- 1) Product image storage: public-read bucket, admin-only writes.
-- 2) admin_stats(): exact headline totals over the whole database so the
--    admin panel never silently under-reports when list queries hit their
--    row limits. Commission/cashback are NET of 'reversal' rows.
-- 3) Remaining input validation at the DB layer: image/avatar URL scheme
--    and length, withdrawal amount rounded to paisa.

-- ---------------------------------------------------------------------------
-- 1) Storage bucket + policies
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public read (product photos are shown to every visitor). No other bucket
-- is exposed by these policies: each is scoped to product-images only.
drop policy if exists "product images public read" on storage.objects;
create policy "product images public read"
  on storage.objects for select
  to public
  using (bucket_id = 'product-images');

-- Writes: admins only (same has_role check as the rest of the panel).
drop policy if exists "product images admin insert" on storage.objects;
create policy "product images admin insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'product-images'
    and public.has_role(auth.uid(), 'admin'::public.app_role)
  );

drop policy if exists "product images admin update" on storage.objects;
create policy "product images admin update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'product-images'
    and public.has_role(auth.uid(), 'admin'::public.app_role)
  )
  with check (
    bucket_id = 'product-images'
    and public.has_role(auth.uid(), 'admin'::public.app_role)
  );

drop policy if exists "product images admin delete" on storage.objects;
create policy "product images admin delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'product-images'
    and public.has_role(auth.uid(), 'admin'::public.app_role)
  );

-- ---------------------------------------------------------------------------
-- 2) Exact admin totals
-- ---------------------------------------------------------------------------
create or replace function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'Forbidden';
  end if;
  return jsonb_build_object(
    'revenue', (select coalesce(sum(total), 0) from public.orders where status = 'delivered'),
    'delivered_orders', (select count(*) from public.orders where status = 'delivered'),
    'cancelled_orders', (select count(*) from public.orders where status = 'cancelled'),
    'open_orders', (select count(*) from public.orders where status in ('pending', 'confirmed', 'shipped')),
    'total_orders', (select count(*) from public.orders),
    'total_users', (select count(*) from public.profiles),
    'active_users', (select count(*) from public.profiles where is_active),
    'wallet_liability', (select coalesce(sum(wallet_balance), 0) from public.profiles),
    -- Net of reversals: cancelling a delivered order writes negative
    -- 'reversal' ledger rows, so they must count against commission.
    'commission_net', (select coalesce(sum(amount), 0) from public.wallet_transactions
                        where kind in ('referral', 'reversal')),
    'cashback_net', (select coalesce(sum(amount), 0) from public.wallet_transactions
                      where kind = 'purchase_cashback'),
    'withdrawn_total', (select coalesce(sum(amount), 0) from public.withdrawals where status = 'approved'),
    'pending_withdrawals', (select count(*) from public.withdrawals where status = 'pending'),
    'pending_withdrawal_amount', (select coalesce(sum(amount), 0) from public.withdrawals where status = 'pending')
  );
end;
$$;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3) Validation constraints (NOT VALID first, then validate if possible —
--    same pattern as 20261229050000; new writes are always checked)
-- ---------------------------------------------------------------------------
do $$
declare
  c record;
begin
  for c in
    select * from (values
      ('products', 'products_image_url_safe',
       'char_length(image_url) <= 1000 and (image_url = '''' or image_url like ''/%'' and image_url not like ''//%'' or image_url like ''https://%'')'),
      ('profiles', 'profiles_avatar_url_safe',
       'char_length(avatar_url) <= 1000 and (avatar_url = '''' or avatar_url like ''/%'' and avatar_url not like ''//%'' or avatar_url like ''https://%'')'),
      ('withdrawals', 'withdrawals_amount_rounded',
       'amount = round(amount, 2)')
    ) as t(tbl, con, expr)
  loop
    if not exists (
      select 1 from pg_constraint
       where conname = c.con and conrelid = ('public.' || c.tbl)::regclass
    ) then
      execute format('alter table public.%I add constraint %I check (%s) not valid',
                     c.tbl, c.con, c.expr);
    end if;
    begin
      execute format('alter table public.%I validate constraint %I', c.tbl, c.con);
    exception when others then
      raise notice 'constraint % not validated (legacy rows?)', c.con;
    end;
  end loop;
end $$;
