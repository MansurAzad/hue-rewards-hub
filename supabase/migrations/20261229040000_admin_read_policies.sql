-- Admin read access via RLS (2026-12-29).
--
-- The admin panel used to read everything through the service-role client,
-- so without SUPABASE_SERVICE_ROLE_KEY in the hosting env every section
-- sat on "loading" and then failed. These SELECT-only policies let a
-- signed-in admin read the tables the panel needs with their own JWT.
-- Ordinary users gain nothing: has_role() is SECURITY DEFINER and only
-- true for accounts with the admin role. No write access is added;
-- order status, commission, wallet and withdrawal changes still go
-- through server functions with the service key.
-- Idempotent: safe to re-run.

drop policy if exists "admin read products" on public.products;
create policy "admin read products"
  on public.products for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

drop policy if exists "admin read orders" on public.orders;
create policy "admin read orders"
  on public.orders for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

drop policy if exists "admin read order_items" on public.order_items;
create policy "admin read order_items"
  on public.order_items for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

drop policy if exists "admin read profiles" on public.profiles;
create policy "admin read profiles"
  on public.profiles for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

drop policy if exists "admin read user_roles" on public.user_roles;
create policy "admin read user_roles"
  on public.user_roles for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

drop policy if exists "admin read wallet_transactions" on public.wallet_transactions;
create policy "admin read wallet_transactions"
  on public.wallet_transactions for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

drop policy if exists "admin read withdrawals" on public.withdrawals;
create policy "admin read withdrawals"
  on public.withdrawals for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

-- SELECT grants already exist for authenticated on these tables; restate
-- them so a fresh database built from migrations behaves the same.
grant select on public.products, public.orders, public.order_items,
  public.profiles, public.user_roles, public.wallet_transactions,
  public.withdrawals
  to authenticated;
