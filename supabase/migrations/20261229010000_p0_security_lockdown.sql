-- ============================================================================
-- CARTIVA MART — P0 security lockdown (2026-12-29)
--
-- Idempotent: safe to run more than once (Lovable / Supabase SQL editor).
-- Fixes audit P0-1..P0-5:
--   P0-1 distribute_commissions had no delivered/admin guard and no REVOKE.
--   P0-2 "own orders update" policy let a customer rewrite status/amounts.
--   P0-3 profiles/user_roles/wallet_transactions/withdrawals RLS + grants
--        were not in the repo at all.
--   P0-4 stock oversell (app-side atomic decrement ships with this change;
--        a stock >= 0 check is added here as a backstop).
--   P0-5 any-to-any order status changes with no commission reversal.
--
-- Commission amounts stay config-driven (commission_settings). Level 1 can be
-- a fixed taka amount (level1_fixed > 0) or the old percentage
-- (level1_fixed = 0 -> level1_percent). Max levels is capped at 8.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Config: level1_fixed key (0 = keep percentage mode until owner sets it),
--    cap max_levels at 8.
-- ----------------------------------------------------------------------------
-- Owner-confirmed amounts (2026-12-29): L1=100, L2=80, L3=50, L4-L7=20,
-- L8=30, total 340 taka. Buyer gets no separate self cashback.
-- commission_every_order: 1 = pay on every delivered order (current
-- assumption), 0 = pay only on the buyer's first (activation) order.
INSERT INTO public.commission_settings (key, value, description) VALUES
  ('self_cashback', 0, 'ক্রেতার নিজের ক্যাশব্যাক (৳) — মালিকের সিদ্ধান্তে ০'),
  ('level1_fixed', 100, 'লেভেল ১ fixed কমিশন (৳)'),
  ('level2_fixed', 80, 'লেভেল ২ fixed কমিশন (৳)'),
  ('level3_fixed', 50, 'লেভেল ৩ fixed কমিশন (৳)'),
  ('level4_fixed', 20, 'লেভেল ৪ fixed কমিশন (৳)'),
  ('level5_fixed', 20, 'লেভেল ৫ fixed কমিশন (৳)'),
  ('level6_fixed', 20, 'লেভেল ৬ fixed কমিশন (৳)'),
  ('level7_fixed', 20, 'লেভেল ৭ fixed কমিশন (৳)'),
  ('level8_fixed', 30, 'লেভেল ৮ fixed কমিশন (৳)'),
  ('max_levels', 8, 'সর্বোচ্চ রেফারেল লেভেল'),
  ('commission_every_order', 1, '১ = প্রতি delivered order-এ কমিশন, ০ = শুধু প্রথম activation order-এ')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, description = EXCLUDED.description;

UPDATE public.commission_settings SET value = 8 WHERE key = 'max_levels' AND value > 8;

-- ----------------------------------------------------------------------------
-- 1. has_role: SECURITY DEFINER so RLS policies can use it without recursion.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role
  );
$$;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. distribute_commissions: delivered-only + caller guard + cycle guard.
--    Self cashback ledger row is written only when activation actually
--    happens (previously written on every delivered order, inflating reports).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.distribute_commissions(_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o record;
  upline uuid;
  lvl int;
  amt numeric(12,2);
  base numeric(12,2);
  buyer_name text;
  cfg record;
  fixed numeric[];
  max_lv int;
  self_cash numeric(12,2);
  lv1_pct numeric(5,2);
  lv1_fixed numeric(12,2);
  activated boolean;
  was_active boolean;
  pay_commissions boolean;
  visited uuid[];
begin
  -- Caller guard: service_role / direct DB access has no auth.uid().
  -- A signed-in caller must be an admin. (EXECUTE is also revoked below.)
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'distribute_commissions: admin only';
  end if;

  select * into o from public.orders where id = _order_id for update;
  if o is null or o.commissions_paid then return; end if;

  -- P0-1: never pay out before the order is actually delivered.
  if o.status <> 'delivered' then
    raise exception 'distribute_commissions: order % is not delivered (status %)', _order_id, o.status;
  end if;

  select
    coalesce(max(case when key = 'self_cashback' then value end), 0) as self_cashback,
    coalesce(max(case when key = 'level1_percent' then value end), 10) as level1_percent,
    coalesce(max(case when key = 'level1_fixed' then value end), 100) as level1_fixed,
    coalesce(max(case when key = 'commission_every_order' then value end), 1) as commission_every_order,
    coalesce(max(case when key = 'max_levels' then value end), 8) as max_levels,
    array[
      coalesce(max(case when key = 'level2_fixed' then value end), 80),
      coalesce(max(case when key = 'level3_fixed' then value end), 50),
      coalesce(max(case when key = 'level4_fixed' then value end), 20),
      coalesce(max(case when key = 'level5_fixed' then value end), 20),
      coalesce(max(case when key = 'level6_fixed' then value end), 20),
      coalesce(max(case when key = 'level7_fixed' then value end), 15),
      coalesce(max(case when key = 'level8_fixed' then value end), 30)
    ] as fixed_values
  into cfg
  from public.commission_settings;

  self_cash := coalesce(cfg.self_cashback, 0);
  lv1_pct := coalesce(cfg.level1_percent, 10);
  lv1_fixed := coalesce(cfg.level1_fixed, 0);
  max_lv := least(greatest(coalesce(cfg.max_levels, 8), 1), 8);
  fixed := coalesce(cfg.fixed_values, array[80,50,20,20,20,20,30]::numeric[]);

  base := greatest(coalesce(nullif(o.subtotal, 0), o.total) - coalesce(o.discount, 0), 0);

  select full_name, is_active into buyer_name, was_active from public.profiles where id = o.user_id;
  -- One-switch rule: commission_every_order=1 pays on every delivered order;
  -- 0 pays only on the buyer's first (activation) order.
  pay_commissions := coalesce(cfg.commission_every_order, 1) >= 1 or not coalesce(was_active, false);

  update public.profiles
    set is_active = true,
        wallet_balance = wallet_balance + self_cash
    where id = o.user_id and is_active = false;
  activated := found;

  if activated and self_cash > 0 then
    insert into public.wallet_transactions (user_id, amount, kind, order_id, description)
    values (o.user_id, self_cash, 'purchase_cashback', o.id, 'নিজের কেনাকাটার ক্যাশব্যাক');
  end if;

  select referred_by into upline from public.profiles where id = o.user_id;
  visited := array[o.user_id];
  lvl := 1;
  while pay_commissions and upline is not null and lvl <= max_lv loop
    -- Cycle / self-referral guard: never pay the same person twice in a chain.
    if upline = any(visited) then exit; end if;
    visited := visited || upline;

    if lvl = 1 then
      amt := case when lv1_fixed > 0 then lv1_fixed else round(base * (lv1_pct / 100), 2) end;
    elsif lvl <= array_length(fixed, 1) + 1 then
      amt := fixed[lvl - 1];
    else
      amt := 0;
    end if;

    if amt > 0 then
      update public.profiles set wallet_balance = wallet_balance + amt where id = upline;
      insert into public.wallet_transactions (user_id, amount, kind, level, order_id, from_user_id, description)
      values (upline, amt, 'referral', lvl, o.id, o.user_id, 'লেভেল ' || lvl || ' রেফারেল বোনাস (' || coalesce(buyer_name,'') || ')');
    end if;

    select referred_by into upline from public.profiles where id = upline;
    lvl := lvl + 1;
  end loop;

  update public.orders set commissions_paid = true where id = _order_id;
end;
$function$;

REVOKE ALL ON FUNCTION public.distribute_commissions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.distribute_commissions(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Commission reversal (P0-5): delivered order cancelled/returned.
--    Every original referral/cashback row for the order gets a negative
--    'reversal' ledger row and the wallet is reduced. A wallet may go
--    negative (money already withdrawn): the negative balance is a debt that
--    future earnings offset, and withdrawals stay blocked until it clears.
--    If the buyer's activation cashback is reversed and they have no other
--    delivered, commission-paid order, the account goes back to inactive.
-- ----------------------------------------------------------------------------
ALTER TABLE public.wallet_transactions
  ADD COLUMN IF NOT EXISTS reverses_transaction_id uuid REFERENCES public.wallet_transactions(id);

CREATE UNIQUE INDEX IF NOT EXISTS wallet_transactions_reverses_uidx
  ON public.wallet_transactions (reverses_transaction_id)
  WHERE reverses_transaction_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.reverse_commissions(_order_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  o record;
  tx record;
  cashback_reversed boolean := false;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'reverse_commissions: admin only';
  end if;

  select * into o from public.orders where id = _order_id for update;
  if o is null or not o.commissions_paid then return; end if;
  if o.status <> 'cancelled' then
    raise exception 'reverse_commissions: order % is not cancelled (status %)', _order_id, o.status;
  end if;

  for tx in
    select t.*
    from public.wallet_transactions t
    where t.order_id = _order_id
      and t.kind in ('referral', 'purchase_cashback')
      and t.amount > 0
      and not exists (
        select 1 from public.wallet_transactions r where r.reverses_transaction_id = t.id
      )
    order by t.created_at
  loop
    update public.profiles
      set wallet_balance = wallet_balance - tx.amount
      where id = tx.user_id;

    insert into public.wallet_transactions
      (user_id, amount, kind, level, order_id, from_user_id, description, reverses_transaction_id)
    values
      (tx.user_id, -tx.amount, 'reversal', tx.level, _order_id, tx.from_user_id,
       'কমিশন ফেরত (অর্ডার বাতিল/ফেরত)', tx.id);

    if tx.kind = 'purchase_cashback' and tx.user_id = o.user_id then
      cashback_reversed := true;
    end if;
  end loop;

  if cashback_reversed and not exists (
    select 1 from public.orders other
    where other.user_id = o.user_id
      and other.id <> o.id
      and other.status = 'delivered'
      and other.commissions_paid
  ) then
    update public.profiles set is_active = false where id = o.user_id;
  end if;

  update public.orders set commissions_paid = false where id = _order_id;
end;
$function$;

REVOKE ALL ON FUNCTION public.reverse_commissions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_commissions(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Order guard trigger (P0-2/P0-5 backstop, applies to service_role too):
--    money columns are immutable after insert; status may only move forward
--    (pending -> confirmed -> shipped -> delivered, any open state ->
--    cancelled, delivered -> cancelled for returns; cancelled is terminal);
--    commissions_paid flips only false->true on delivered and true->false
--    on cancelled (the reversal path).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_order_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
begin
  if NEW.user_id is distinct from OLD.user_id
     or NEW.subtotal is distinct from OLD.subtotal
     or NEW.total is distinct from OLD.total
     or NEW.discount is distinct from OLD.discount
     or NEW.delivery_charge is distinct from OLD.delivery_charge then
    raise exception 'order money columns are immutable';
  end if;

  if NEW.status is distinct from OLD.status then
    if not (
      (OLD.status = 'pending'   and NEW.status in ('confirmed', 'shipped', 'delivered', 'cancelled')) or
      (OLD.status = 'confirmed' and NEW.status in ('shipped', 'delivered', 'cancelled')) or
      (OLD.status = 'shipped'   and NEW.status in ('delivered', 'cancelled')) or
      (OLD.status = 'delivered' and NEW.status = 'cancelled')
    ) then
      raise exception 'invalid order status transition % -> %', OLD.status, NEW.status;
    end if;
  end if;

  if NEW.commissions_paid is distinct from OLD.commissions_paid then
    if OLD.commissions_paid = false and NEW.commissions_paid = true and NEW.status <> 'delivered' then
      raise exception 'commissions can only be marked paid on a delivered order';
    end if;
    if OLD.commissions_paid = true and NEW.commissions_paid = false and NEW.status <> 'cancelled' then
      raise exception 'commissions can only be un-marked on a cancelled order';
    end if;
  end if;

  NEW.updated_at := now();
  return NEW;
end;
$$;

DROP TRIGGER IF EXISTS guard_order_update ON public.orders;
CREATE TRIGGER guard_order_update
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_update();

-- Withdrawal status may only move pending -> approved/rejected.
CREATE OR REPLACE FUNCTION public.guard_withdrawal_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
begin
  if NEW.amount is distinct from OLD.amount or NEW.user_id is distinct from OLD.user_id then
    raise exception 'withdrawal amount/owner are immutable';
  end if;
  if NEW.status is distinct from OLD.status
     and not (OLD.status = 'pending' and NEW.status in ('approved', 'rejected')) then
    raise exception 'invalid withdrawal status transition % -> %', OLD.status, NEW.status;
  end if;
  return NEW;
end;
$$;

DROP TRIGGER IF EXISTS guard_withdrawal_update ON public.withdrawals;
CREATE TRIGGER guard_withdrawal_update
  BEFORE UPDATE ON public.withdrawals
  FOR EACH ROW EXECUTE FUNCTION public.guard_withdrawal_update();

-- Stock backstop (P0-4). NOT VALID first so pre-existing bad rows cannot
-- block the migration; validation is attempted but not fatal.
DO $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'products_stock_nonnegative' and conrelid = 'public.products'::regclass
  ) then
    alter table public.products
      add constraint products_stock_nonnegative check (stock >= 0) not valid;
  end if;
  begin
    alter table public.products validate constraint products_stock_nonnegative;
  exception when others then
    raise notice 'products_stock_nonnegative not validated (existing negative stock?)';
  end;
end $$;

-- ----------------------------------------------------------------------------
-- 5. RLS + grants (P0-2/P0-3). Principle: customers read their own rows and
--    update only safe profile columns; every money write goes through the
--    server (service_role), which bypasses RLS. Column/table grants are
--    revoked so even an unknown leftover permissive policy cannot be used.
--    Known dangerous policy "own orders update" is dropped. Other unknown
--    policies are left in place but rendered harmless by the grant revokes.
-- ----------------------------------------------------------------------------

-- profiles: own read; update only full_name/phone/avatar_url.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, phone, avatar_url) ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
DROP POLICY IF EXISTS "p0 profiles own read" ON public.profiles;
CREATE POLICY "p0 profiles own read" ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);
DROP POLICY IF EXISTS "p0 profiles own safe update" ON public.profiles;
CREATE POLICY "p0 profiles own safe update" ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- user_roles: own read only; nobody can make themselves admin from the client.
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
DROP POLICY IF EXISTS "p0 user_roles own read" ON public.user_roles;
CREATE POLICY "p0 user_roles own read" ON public.user_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- wallet_transactions: own read only; ledger rows are server-written.
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wallet_transactions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.wallet_transactions TO authenticated;
GRANT ALL ON public.wallet_transactions TO service_role;
DROP POLICY IF EXISTS "p0 wallet own read" ON public.wallet_transactions;
CREATE POLICY "p0 wallet own read" ON public.wallet_transactions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- withdrawals: own read only; requests are inserted by the server function
-- after balance checks, approvals by admin server function.
ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.withdrawals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.withdrawals TO authenticated;
GRANT ALL ON public.withdrawals TO service_role;
DROP POLICY IF EXISTS "p0 withdrawals own read" ON public.withdrawals;
CREATE POLICY "p0 withdrawals own read" ON public.withdrawals
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- orders: own read only (admin reads via service_role). Drop the dangerous
-- unrestricted own-update policy from migration 20260909141046.
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.orders TO authenticated;
GRANT ALL ON public.orders TO service_role;
DROP POLICY IF EXISTS "own orders update" ON public.orders;
DROP POLICY IF EXISTS "p0 orders own read" ON public.orders;
CREATE POLICY "p0 orders own read" ON public.orders
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- order_items: read items of own orders; writes are server-only.
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_items TO authenticated;
GRANT ALL ON public.order_items TO service_role;
DROP POLICY IF EXISTS "p0 order_items own read" ON public.order_items;
CREATE POLICY "p0 order_items own read" ON public.order_items
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = order_items.order_id AND o.user_id = auth.uid()
  ));

-- products: public read of active products; writes are admin server-only.
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.products FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.products TO anon, authenticated;
GRANT ALL ON public.products TO service_role;
DROP POLICY IF EXISTS "p0 products public read" ON public.products;
CREATE POLICY "p0 products public read" ON public.products
  FOR SELECT TO anon, authenticated USING (is_active = true);

-- commission_settings: authenticated read; admin write (fixes the missing
-- INSERT/UPDATE grant that broke the admin Rules tab). No anon access.
ALTER TABLE public.commission_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.commission_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.commission_settings TO authenticated;
GRANT ALL ON public.commission_settings TO service_role;
DROP POLICY IF EXISTS "Admins can manage commission settings" ON public.commission_settings;
CREATE POLICY "Admins can manage commission settings" ON public.commission_settings
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "Authenticated users can read commission settings" ON public.commission_settings;
CREATE POLICY "Authenticated users can read commission settings" ON public.commission_settings
  FOR SELECT TO authenticated USING (true);
