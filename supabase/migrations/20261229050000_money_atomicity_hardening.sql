-- ============================================================================
-- CARTIVA MART — money atomicity + DB hardening (2026-12-29, fix worker 1/3)
--
-- Idempotent: safe to run more than once.
-- 1. Withdrawals: request/process/adjust become single-transaction RPCs
--    (row lock + conditional debit + ledger) — no double-pay race.
-- 2. Orders: place_order RPC = order + items + stock + coupon in ONE
--    transaction, with client idempotency key unique(user_id, key);
--    a repeated key returns the original order instead of duplicating it.
-- 3. Cancel reconcile RPC: commission reversal + stock restore + coupon
--    release, each exactly once, retryable on an already-cancelled order.
-- 4. Coupon codes no longer readable by ordinary authenticated users
--    (admin-only SELECT policy; validate/place run server-side).
-- 5. Reviews: direct INSERT/UPDATE revoked; only the server submitReview
--    path (delivered-order check) can write. Own DELETE stays.
-- 6. Check constraints, FK/lookup indexes, duplicate-policy cleanup,
--    rls_auto_enable / trigger-function EXECUTE revoked.
-- 7. Level-7 fallback 15 -> 20 (owner rule 100/80/50/20/20/20/20/30 = 340).
-- Commission amounts, inactive-account and minimum-order rules unchanged.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Order bookkeeping columns for idempotency + exactly-once cancel repair.
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS idempotency_key uuid;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS stock_restored boolean NOT NULL DEFAULT false;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS coupon_released boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS orders_user_idempotency_uidx
  ON public.orders (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Orders cancelled before this migration already had stock restored by the
-- old app code, but their coupon use was never released: mark only the
-- stock side done so reconcile can still release the coupon exactly once.
UPDATE public.orders SET stock_restored = true
 WHERE status = 'cancelled' AND stock_restored = false
   AND created_at < timestamptz '2026-12-29 00:00:00+06';

-- ----------------------------------------------------------------------------
-- 1. Withdrawal RPCs (single transaction each).
--    Caller guard mirrors distribute_commissions: service_role has no
--    auth.uid(); a signed-in caller of the admin RPCs must be an admin.
--    EXECUTE is granted to service_role only; the app checks auth first.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_withdrawal(
  _user_id uuid, _amount numeric, _method text, _account_number text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  p record;
  min_wd numeric;
  held numeric;
  existing uuid;
  new_id uuid;
begin
  if _amount is null or _amount <= 0 then
    raise exception 'সঠিক পরিমাণ দিন';
  end if;
  if _method not in ('bkash', 'nagad', 'rocket') then
    raise exception 'পেমেন্ট মাধ্যম নির্বাচন করুন';
  end if;
  if _account_number !~ '^01[3-9][0-9]{8}$' then
    raise exception 'সঠিক অ্যাকাউন্ট নম্বর দিন';
  end if;

  -- Lock the profile row: concurrent requests for the same user serialize,
  -- so the balance-minus-pending check cannot be raced.
  select wallet_balance, is_active into p
    from public.profiles where id = _user_id for update;
  if p is null then raise exception 'অ্যাকাউন্ট পাওয়া যায়নি'; end if;
  if not p.is_active then
    raise exception 'অ্যাকাউন্ট অ্যাক্টিভ হওয়ার পর উত্তোলন করা যাবে';
  end if;

  -- Duplicate guard: an identical pending request in the last 30 seconds is
  -- a double-click/retry — return it instead of creating a second hold.
  select id into existing from public.withdrawals
   where user_id = _user_id and status = 'pending'
     and amount = _amount and method = _method
     and account_number = _account_number
     and created_at > now() - interval '30 seconds'
   order by created_at desc limit 1;
  if existing is not null then return existing; end if;

  select coalesce(max(value), 100) into min_wd
    from public.commission_settings where key = 'withdrawal_min';
  if _amount < min_wd then
    raise exception 'সর্বনিম্ন % টাকা উত্তোলন করা যাবে', min_wd;
  end if;

  select coalesce(sum(amount), 0) into held
    from public.withdrawals where user_id = _user_id and status = 'pending';
  if _amount > p.wallet_balance - held then
    raise exception 'পর্যাপ্ত ব্যালেন্স নেই';
  end if;

  insert into public.withdrawals (user_id, amount, method, account_number)
  values (_user_id, _amount, _method, _account_number)
  returning id into new_id;
  return new_id;
end;
$function$;
REVOKE ALL ON FUNCTION public.request_withdrawal(uuid, numeric, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_withdrawal(uuid, numeric, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.process_withdrawal(
  _withdrawal_id uuid, _approve boolean, _note text DEFAULT ''
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  wd record;
  debited int;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন উত্তোলন প্রসেস করতে পারবেন';
  end if;

  -- Lock + pending check in one step: a second concurrent approve waits,
  -- then sees the final status and refuses. No double-pay.
  select * into wd from public.withdrawals where id = _withdrawal_id for update;
  if wd is null then raise exception 'উত্তোলন রিকোয়েস্ট পাওয়া যায়নি'; end if;
  if wd.status <> 'pending' then
    raise exception 'এই রিকোয়েস্টটি আগেই প্রসেস হয়েছে';
  end if;

  if _approve then
    -- Atomic conditional debit: succeeds only if the balance still covers it.
    update public.profiles
       set wallet_balance = wallet_balance - wd.amount
     where id = wd.user_id and wallet_balance >= wd.amount;
    get diagnostics debited = row_count;
    if debited = 0 then raise exception 'ইউজারের পর্যাপ্ত ব্যালেন্স নেই'; end if;

    insert into public.wallet_transactions (user_id, amount, kind, description)
    values (wd.user_id, -wd.amount, 'withdrawal',
            'উত্তোলন (' || wd.method || ' · ' || wd.account_number || ')');
  end if;

  update public.withdrawals
     set status = case when _approve then 'approved' else 'rejected' end,
         processed_at = now()
   where id = wd.id and status = 'pending';

  insert into public.notifications (user_id, title, body, link)
  values (
    wd.user_id,
    case when _approve then 'উত্তোলন অনুমোদিত' else 'উত্তোলন বাতিল' end,
    case when _approve
         then '৳' || wd.amount || ' টাকা ' || wd.method || ' (' || wd.account_number || ') এ পাঠানো হয়েছে।'
         else coalesce(nullif(trim(coalesce(_note, '')), ''),
                       '৳' || wd.amount || ' টাকার উত্তোলন রিকোয়েস্ট বাতিল করা হয়েছে।')
    end,
    '/dashboard'
  );

  return jsonb_build_object(
    'user_id', wd.user_id, 'amount', wd.amount, 'method', wd.method,
    'account_number', wd.account_number,
    'status', case when _approve then 'approved' else 'rejected' end
  );
end;
$function$;
REVOKE ALL ON FUNCTION public.process_withdrawal(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_withdrawal(uuid, boolean, text) TO service_role;

CREATE OR REPLACE FUNCTION public.adjust_wallet(
  _user_id uuid, _amount numeric, _description text
) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  bal numeric;
  next_bal numeric;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন ওয়ালেট সমন্বয় করতে পারবেন';
  end if;
  if _amount is null or _amount = 0 then
    raise exception 'সঠিক পরিমাণ দিন (ঋণাত্মকও দেওয়া যাবে)';
  end if;
  if coalesce(trim(_description), '') = '' then
    raise exception 'কারণ লিখুন';
  end if;

  select wallet_balance into bal from public.profiles where id = _user_id for update;
  if bal is null then raise exception 'ইউজার পাওয়া যায়নি'; end if;
  next_bal := bal + _amount;
  if next_bal < 0 then raise exception 'ব্যালেন্স ঋণাত্মক করা যাবে না'; end if;

  update public.profiles set wallet_balance = next_bal where id = _user_id;
  insert into public.wallet_transactions (user_id, amount, kind, description)
  values (_user_id, _amount, 'adjustment', left(trim(_description), 200));
  insert into public.notifications (user_id, title, body, link)
  values (_user_id, 'ওয়ালেট সমন্বয়',
          (case when _amount > 0 then '+' else '' end) || '৳' || _amount || ' — ' || left(trim(_description), 200),
          '/dashboard');
  return next_bal;
end;
$function$;
REVOKE ALL ON FUNCTION public.adjust_wallet(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_wallet(uuid, numeric, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. place_order: order + items + stock + coupon in ONE transaction.
--    Idempotency: unique(user_id, idempotency_key); a repeat of the same key
--    returns the original order (duplicate=true) with no new stock/coupon use.
--    Any failure rolls the whole thing back — no half-reserved stock.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.place_order(
  _user_id uuid,
  _idempotency_key uuid,
  _name text,
  _phone text,
  _address text,
  _note text,
  _inside_dhaka boolean,
  _coupon_code text,
  _items jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  existing record;
  line record;
  prod record;
  cpn record;
  cfg record;
  subtotal_v numeric(12,2) := 0;
  delivery_v numeric(12,2);
  discount_v numeric(12,2) := 0;
  total_v numeric(12,2);
  coupon_v text := upper(trim(coalesce(_coupon_code, '')));
  new_order uuid;
  changed int;
begin
  -- Fast path: same key already placed -> return that order untouched.
  if _idempotency_key is not null then
    select id, total, subtotal, delivery_charge, discount into existing
      from public.orders
     where user_id = _user_id and idempotency_key = _idempotency_key;
    if existing is not null then
      return jsonb_build_object(
        'order_id', existing.id, 'total', existing.total,
        'subtotal', existing.subtotal, 'delivery', existing.delivery_charge,
        'discount', existing.discount, 'duplicate', true);
    end if;
  end if;

  if _items is null or jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 then
    raise exception 'কার্ট খালি';
  end if;

  -- Aggregate duplicate lines, cap 99 per product (same rule as the app),
  -- lock product rows in id order so concurrent orders cannot oversell
  -- or deadlock each other.
  for line in
    select (e ->> 'id')::uuid as pid,
           least(sum(greatest(floor(coalesce((e ->> 'quantity')::numeric, 0)), 0)), 99)::int as qty
      from jsonb_array_elements(_items) e
     group by (e ->> 'id')::uuid
     order by pid
  loop
    if line.qty < 1 then raise exception 'কার্টের পরিমাণ সঠিক নয়'; end if;
    select id, name, price, stock, is_active into prod
      from public.products where id = line.pid for update;
    if prod is null or not prod.is_active then
      raise exception 'কার্টের কোনো পণ্য এখন আর পাওয়া যাচ্ছে না';
    end if;
    if prod.stock < line.qty then
      raise exception '"%" এর পর্যাপ্ত স্টক নেই (বাকি %)', prod.name, prod.stock;
    end if;
    subtotal_v := subtotal_v + prod.price * line.qty;
  end loop;

  select
    coalesce(max(case when key = 'delivery_charge_dhaka' then value end), 60) as dhaka,
    coalesce(max(case when key = 'delivery_charge_outside' then value end), 120) as outside,
    coalesce(max(case when key = 'free_delivery_min' then value end), 0) as free_min
  into cfg from public.commission_settings;

  delivery_v := case
    when cfg.free_min > 0 and subtotal_v >= cfg.free_min then 0
    when coalesce(_inside_dhaka, true) then cfg.dhaka
    else cfg.outside end;

  -- Coupon: row lock serializes use-count checks; the increment below is
  -- additionally conditional on max_uses, in the same transaction.
  if coupon_v <> '' then
    select * into cpn from public.coupons where code = coupon_v for update;
    if cpn is null or not cpn.is_active
       or (cpn.expires_at is not null and cpn.expires_at < now())
       or (cpn.max_uses > 0 and cpn.used_count >= cpn.max_uses)
       or subtotal_v < cpn.min_order then
      raise exception 'কুপনটি ব্যবহার করা যাচ্ছে না';
    end if;
    discount_v := least(
      case when cpn.discount_type = 'percent'
           then round(subtotal_v * cpn.value / 100, 2)
           else cpn.value end,
      subtotal_v);
  end if;

  total_v := greatest(0, subtotal_v + delivery_v - discount_v);

  -- Insert the order first: the unique idempotency index makes a concurrent
  -- duplicate wait here, then raise unique_violation, which we turn into
  -- "return the original" — its stock/coupon were never touched by us.
  begin
    insert into public.orders (
      user_id, customer_name, phone, address, subtotal, delivery_charge,
      discount, coupon_code, note, is_inside_dhaka, total, idempotency_key)
    values (
      _user_id, _name, _phone, _address, subtotal_v, delivery_v,
      discount_v, coupon_v, coalesce(_note, ''), coalesce(_inside_dhaka, true),
      total_v, _idempotency_key)
    returning id into new_order;
  exception when unique_violation then
    select id, total, subtotal, delivery_charge, discount into existing
      from public.orders
     where user_id = _user_id and idempotency_key = _idempotency_key;
    if existing is null then raise; end if;
    return jsonb_build_object(
      'order_id', existing.id, 'total', existing.total,
      'subtotal', existing.subtotal, 'delivery', existing.delivery_charge,
      'discount', existing.discount, 'duplicate', true);
  end;

  for line in
    select (e ->> 'id')::uuid as pid,
           least(sum(greatest(floor(coalesce((e ->> 'quantity')::numeric, 0)), 0)), 99)::int as qty
      from jsonb_array_elements(_items) e
     group by (e ->> 'id')::uuid
     order by pid
  loop
    select name, price into prod from public.products where id = line.pid;
    -- Conditional decrement as a second guard behind the row lock.
    update public.products set stock = stock - line.qty, updated_at = now()
     where id = line.pid and stock >= line.qty;
    get diagnostics changed = row_count;
    if changed = 0 then
      raise exception '"%" এর পর্যাপ্ত স্টক নেই', prod.name;
    end if;
    insert into public.order_items (order_id, product_id, product_name, quantity, unit_price)
    values (new_order, line.pid, prod.name, line.qty, prod.price);
  end loop;

  if coupon_v <> '' then
    update public.coupons
       set used_count = used_count + 1, updated_at = now()
     where code = coupon_v and (max_uses = 0 or used_count < max_uses);
    get diagnostics changed = row_count;
    if changed = 0 then raise exception 'কুপনের ব্যবহারের সীমা শেষ'; end if;
  end if;

  insert into public.order_status_history (order_id, status, note, changed_by)
  values (new_order, 'pending', 'অর্ডার গ্রহণ করা হয়েছে', _user_id);
  insert into public.notifications (user_id, title, body, link)
  values (_user_id, 'অর্ডার সফল হয়েছে',
          'আপনার অর্ডার (৳' || total_v || ') গ্রহণ করা হয়েছে। শীঘ্রই কনফার্ম করা হবে।',
          '/orders/' || new_order);

  return jsonb_build_object(
    'order_id', new_order, 'total', total_v, 'subtotal', subtotal_v,
    'delivery', delivery_v, 'discount', discount_v, 'duplicate', false);
end;
$function$;
REVOKE ALL ON FUNCTION public.place_order(uuid, uuid, text, text, text, text, boolean, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, text, boolean, text, jsonb) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Cancel reconcile: exactly-once, retryable repair for a cancelled order.
--    Commission reversal (if paid), stock restore and coupon release each
--    happen at most once thanks to the flags + reversal unique index.
--    Safe to call repeatedly (admin "retry" on a cancelled order).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reconcile_cancelled_order(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  o record;
  it record;
  did_reverse boolean := false;
  did_stock boolean := false;
  did_coupon boolean := false;
begin
  select * into o from public.orders where id = _order_id for update;
  if o is null then raise exception 'অর্ডার পাওয়া যায়নি'; end if;
  if o.status <> 'cancelled' then
    raise exception 'শুধু বাতিল অর্ডারের মেরামত করা যায়';
  end if;

  if o.commissions_paid then
    perform public.reverse_commissions(_order_id);
    did_reverse := true;
  end if;

  if not o.stock_restored then
    for it in
      select product_id, quantity from public.order_items
       where order_id = _order_id and product_id is not null
    loop
      update public.products
         set stock = stock + it.quantity, updated_at = now()
       where id = it.product_id;
    end loop;
    update public.orders set stock_restored = true where id = _order_id;
    did_stock := true;
  end if;

  if coalesce(o.coupon_code, '') <> '' and not o.coupon_released then
    update public.coupons
       set used_count = greatest(used_count - 1, 0), updated_at = now()
     where code = o.coupon_code;
    update public.orders set coupon_released = true where id = _order_id;
    did_coupon := true;
  end if;

  return jsonb_build_object(
    'reversed', did_reverse, 'stock_restored', did_stock,
    'coupon_released', did_coupon);
end;
$function$;
REVOKE ALL ON FUNCTION public.reconcile_cancelled_order(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_cancelled_order(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Coupon codes: ordinary authenticated users can no longer list/read
--    coupons. Admins keep read (admin panel loads via admin JWT + RLS);
--    validateCoupon/placeOrder read server-side with the service client.
-- ----------------------------------------------------------------------------
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coupons FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.coupons TO authenticated;
GRANT ALL ON public.coupons TO service_role;
DROP POLICY IF EXISTS "auth read active coupons" ON public.coupons;
DROP POLICY IF EXISTS "admin manage coupons" ON public.coupons;
CREATE POLICY "admin manage coupons" ON public.coupons
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- ----------------------------------------------------------------------------
-- 5. Reviews: no direct INSERT/UPDATE from the client (fake reviews).
--    Server submitReview checks a delivered order, then writes with the
--    service client. Public read and own DELETE stay as they were.
-- ----------------------------------------------------------------------------
ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.product_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.product_reviews TO anon, authenticated;
GRANT DELETE ON public.product_reviews TO authenticated;
GRANT ALL ON public.product_reviews TO service_role;
DROP POLICY IF EXISTS "own review insert" ON public.product_reviews;
DROP POLICY IF EXISTS "own review update" ON public.product_reviews;
DROP POLICY IF EXISTS "auth read reviews" ON public.product_reviews;
DROP POLICY IF EXISTS "public read reviews" ON public.product_reviews;
CREATE POLICY "public read reviews" ON public.product_reviews
  FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "own review delete" ON public.product_reviews;
CREATE POLICY "own review delete" ON public.product_reviews
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Notifications: restate own read + read_at-only update (mark-as-read).
REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;

-- ----------------------------------------------------------------------------
-- 6a. Duplicate-policy cleanup: the "base ..." policies duplicate the
--     identical "p0 ..." ones; keep one of each. Admin-read policies from
--     20261229040000 stay (admin panel reads via admin JWT).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "base profiles own read" ON public.profiles;
DROP POLICY IF EXISTS "base profiles own safe update" ON public.profiles;
DROP POLICY IF EXISTS "base user_roles own read" ON public.user_roles;
DROP POLICY IF EXISTS "base orders own read" ON public.orders;
DROP POLICY IF EXISTS "base order_items own read" ON public.order_items;
DROP POLICY IF EXISTS "base wallet own read" ON public.wallet_transactions;
DROP POLICY IF EXISTS "base withdrawals own read" ON public.withdrawals;
DROP POLICY IF EXISTS "base products public read" ON public.products;

-- Trigger/event functions must not be callable by clients.
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_order_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_withdrawal_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.validate_review() FROM PUBLIC, anon, authenticated;

-- Order guard: also freeze coupon_code + idempotency_key after insert.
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
     or NEW.delivery_charge is distinct from OLD.delivery_charge
     or NEW.coupon_code is distinct from OLD.coupon_code
     or NEW.idempotency_key is distinct from OLD.idempotency_key then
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
REVOKE ALL ON FUNCTION public.guard_order_update() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6b. Check constraints. Added NOT VALID then validated; if some legacy row
--     violates one, validation is skipped with a notice instead of failing
--     the whole migration (new writes are still checked either way).
--     Note: profiles.wallet_balance may go negative on commission reversal
--     (debt), so it intentionally has NO >= 0 constraint.
-- ----------------------------------------------------------------------------
DO $$
declare
  c record;
begin
  for c in
    select * from (values
      ('products', 'products_price_nonnegative', 'price >= 0'),
      ('products', 'products_compare_price_nonnegative', 'compare_at_price is null or compare_at_price >= 0'),
      ('products', 'products_name_length', 'char_length(name) between 1 and 200'),
      ('products', 'products_category_length', 'char_length(category) <= 100'),
      ('products', 'products_description_length', 'char_length(description) <= 5000'),
      ('orders', 'orders_amounts_nonnegative', 'total >= 0 and subtotal >= 0 and delivery_charge >= 0 and discount >= 0'),
      ('orders', 'orders_discount_within_subtotal', 'discount <= subtotal'),
      ('orders', 'orders_status_allowed', 'status in (''pending'',''confirmed'',''shipped'',''delivered'',''cancelled'')'),
      ('orders', 'orders_text_lengths', 'char_length(customer_name) between 1 and 100 and char_length(phone) <= 20 and char_length(address) <= 500 and char_length(note) <= 500 and char_length(coupon_code) <= 40 and char_length(cancel_reason) <= 500'),
      ('order_items', 'order_items_quantity_positive', 'quantity > 0 and quantity <= 999'),
      ('order_items', 'order_items_price_nonnegative', 'unit_price >= 0'),
      ('order_items', 'order_items_name_length', 'char_length(product_name) between 1 and 200'),
      ('withdrawals', 'withdrawals_amount_positive', 'amount > 0'),
      ('withdrawals', 'withdrawals_status_allowed', 'status in (''pending'',''approved'',''rejected'')'),
      ('withdrawals', 'withdrawals_method_allowed', 'method in (''bkash'',''nagad'',''rocket'')'),
      ('withdrawals', 'withdrawals_account_length', 'char_length(account_number) between 6 and 20'),
      ('wallet_transactions', 'wallet_tx_amount_nonzero', 'amount <> 0'),
      ('wallet_transactions', 'wallet_tx_kind_allowed', 'kind in (''referral'',''purchase_cashback'',''withdrawal'',''adjustment'',''reversal'')'),
      ('wallet_transactions', 'wallet_tx_level_range', 'level is null or level between 1 and 8'),
      ('wallet_transactions', 'wallet_tx_description_length', 'char_length(description) <= 500'),
      ('coupons', 'coupons_value_positive', 'value > 0'),
      ('coupons', 'coupons_discount_type_allowed', 'discount_type in (''percent'',''fixed'')'),
      ('coupons', 'coupons_percent_cap', 'discount_type <> ''percent'' or value <= 100'),
      ('coupons', 'coupons_counts_nonnegative', 'min_order >= 0 and max_uses >= 0 and used_count >= 0'),
      ('coupons', 'coupons_code_length', 'char_length(code) between 3 and 40'),
      ('product_reviews', 'reviews_rating_range', 'rating between 1 and 5'),
      ('product_reviews', 'reviews_text_lengths', 'char_length(comment) <= 1000 and char_length(reviewer_name) <= 100'),
      ('commission_settings', 'settings_value_nonnegative', 'value >= 0'),
      ('commission_settings', 'settings_max_levels_cap', 'key <> ''max_levels'' or value between 1 and 8'),
      ('commission_settings', 'settings_level1_percent_cap', 'key <> ''level1_percent'' or value <= 100'),
      ('commission_settings', 'settings_every_order_flag', 'key <> ''commission_every_order'' or value in (0, 1)'),
      ('profiles', 'profiles_text_lengths', 'char_length(full_name) <= 100 and char_length(phone) <= 20 and char_length(email) <= 200 and char_length(referral_code) between 1 and 40'),
      ('notifications', 'notifications_text_lengths', 'char_length(title) <= 200 and char_length(body) <= 1000 and char_length(link) <= 500'),
      ('addresses', 'addresses_text_lengths', 'char_length(label) <= 50 and char_length(full_name) <= 100 and char_length(phone) <= 20 and char_length(address) <= 500 and char_length(city) <= 100'),
      ('order_status_history', 'history_status_allowed', 'status in (''pending'',''confirmed'',''shipped'',''delivered'',''cancelled'')'),
      ('order_status_history', 'history_note_length', 'char_length(note) <= 500')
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

-- ----------------------------------------------------------------------------
-- 6c. Indexes for FKs and the hot list queries.
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS orders_created_at_idx ON public.orders (created_at DESC);
CREATE INDEX IF NOT EXISTS orders_user_created_idx ON public.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS products_active_category_idx ON public.products (is_active, category);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS order_items_product_id_idx ON public.order_items (product_id);
CREATE INDEX IF NOT EXISTS order_status_history_order_created_idx ON public.order_status_history (order_id, created_at);
CREATE INDEX IF NOT EXISTS wallet_transactions_user_created_idx ON public.wallet_transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS wallet_transactions_from_user_idx ON public.wallet_transactions (from_user_id);
CREATE INDEX IF NOT EXISTS withdrawals_user_status_idx ON public.withdrawals (user_id, status);
CREATE INDEX IF NOT EXISTS withdrawals_status_created_idx ON public.withdrawals (status, created_at DESC);
CREATE INDEX IF NOT EXISTS product_reviews_product_created_idx ON public.product_reviews (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS product_reviews_user_id_idx ON public.product_reviews (user_id);
CREATE INDEX IF NOT EXISTS addresses_user_id_idx ON public.addresses (user_id);
CREATE INDEX IF NOT EXISTS wishlists_product_id_idx ON public.wishlists (product_id);
CREATE INDEX IF NOT EXISTS order_status_history_changed_by_idx ON public.order_status_history (changed_by);

-- ----------------------------------------------------------------------------
-- 7. distribute_commissions: level-7 fallback 15 -> 20 (owner rule
--    100/80/50/20/20/20/20/30 = 340) and negative settings can never pay
--    a negative amount. Logic otherwise identical to the P0 version.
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
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'distribute_commissions: admin only';
  end if;

  select * into o from public.orders where id = _order_id for update;
  if o is null or o.commissions_paid then return; end if;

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
      coalesce(max(case when key = 'level7_fixed' then value end), 20),
      coalesce(max(case when key = 'level8_fixed' then value end), 30)
    ] as fixed_values
  into cfg
  from public.commission_settings;

  self_cash := greatest(coalesce(cfg.self_cashback, 0), 0);
  lv1_pct := least(greatest(coalesce(cfg.level1_percent, 10), 0), 100);
  lv1_fixed := greatest(coalesce(cfg.level1_fixed, 0), 0);
  max_lv := least(greatest(coalesce(cfg.max_levels, 8), 1), 8);
  fixed := coalesce(cfg.fixed_values, array[80,50,20,20,20,20,30]::numeric[]);

  base := greatest(coalesce(nullif(o.subtotal, 0), o.total) - coalesce(o.discount, 0), 0);

  select full_name, is_active into buyer_name, was_active from public.profiles where id = o.user_id;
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
    if upline = any(visited) then exit; end if;
    visited := visited || upline;

    if lvl = 1 then
      amt := case when lv1_fixed > 0 then lv1_fixed else round(base * (lv1_pct / 100), 2) end;
    elsif lvl <= array_length(fixed, 1) + 1 then
      amt := fixed[lvl - 1];
    else
      amt := 0;
    end if;
    amt := greatest(coalesce(amt, 0), 0);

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
