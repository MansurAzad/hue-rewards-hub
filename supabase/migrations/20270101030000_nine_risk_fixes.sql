-- CARTIVA MART nine-risk audit fixes (2027-01-01, Instagram reel audit):
--  1) Activation reversal: cancelling/returning the order that activated
--     a buyer deactivates them again (self_cashback=0 meant the old
--     cashback-keyed check never fired). Manually activated accounts
--     (activated_by_order_id IS NULL) are never auto-deactivated.
--  2) Order anti-spam: max 5 open orders + max 10 orders/hour per user,
--     so fake COD orders cannot exhaust stock/coupon uses.
--  3) site_settings grant hardening (was missing REVOKE).
--  4) Unique referral-ledger backstop per (order, level).
-- Idempotent: ADD COLUMN/INDEX IF NOT EXISTS, CREATE OR REPLACE.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS activated_by_order_id uuid;

REVOKE ALL ON TABLE public.site_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.site_settings TO anon, authenticated;
GRANT ALL ON TABLE public.site_settings TO service_role;

CREATE UNIQUE INDEX IF NOT EXISTS wallet_tx_referral_order_level_uidx
  ON public.wallet_transactions (order_id, level)
  WHERE kind = 'referral' AND order_id IS NOT NULL AND level IS NOT NULL;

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

  -- Anti-spam guard (nine-risk audit 2027-01-01): fake/abandoned COD
  -- orders must not exhaust stock or coupon uses. A customer may hold at
  -- most 5 open (pending/confirmed/shipped) orders and place at most 10
  -- orders per hour; delivered/cancelled orders free the slot again.
  if (select count(*) from public.orders
       where user_id = _user_id and status in ('pending','confirmed','shipped')) >= 5 then
    raise exception 'আপনার আগের অর্ডারগুলো এখনো চলমান আছে। সেগুলো সম্পন্ন বা বাতিল হলে নতুন অর্ডার করা যাবে।';
  end if;
  if (select count(*) from public.orders
       where user_id = _user_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'অল্প সময়ে অনেক অর্ডার করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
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
    select name, price, commission_enabled into prod from public.products where id = line.pid;
    -- Conditional decrement as a second guard behind the row lock.
    update public.products set stock = stock - line.qty, updated_at = now()
     where id = line.pid and stock >= line.qty;
    get diagnostics changed = row_count;
    if changed = 0 then
      raise exception '"%" এর পর্যাপ্ত স্টক নেই', prod.name;
    end if;
    insert into public.order_items (order_id, product_id, product_name, quantity, unit_price, commission_enabled)
    values (new_order, line.pid, prod.name, line.qty, prod.price, coalesce(prod.commission_enabled, false));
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
  has_commission_item boolean;
  visited uuid[];
  upline_active boolean;
  next_upline uuid;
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
  -- Owner rule 2026-12-31: commission only when the delivered order
  -- contains at least one commission-enabled (package) product. The flag
  -- is snapshotted on order_items at order time; single-only orders pay 0,
  -- a mixed order pays the 8-level total exactly once.
  select exists (
    select 1 from public.order_items
     where order_id = o.id and coalesce(commission_enabled, false)
  ) into has_commission_item;
  pay_commissions := has_commission_item
    and (coalesce(cfg.commission_every_order, 1) >= 1 or not coalesce(was_active, false));

  update public.profiles
    set is_active = true,
        activated_by_order_id = o.id,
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

    select referred_by, is_active into next_upline, upline_active
      from public.profiles where id = upline;
    if not found then exit; end if;

    -- Owner rule 2026-12-29: inactive accounts earn nothing and do not
    -- occupy a level; the next active upline takes that level instead.
    if coalesce(upline_active, false) then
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

      lvl := lvl + 1;
    end if;

    upline := next_upline;
  end loop;

  update public.orders set commissions_paid = true where id = _order_id;
end;
$function$;
REVOKE ALL ON FUNCTION public.distribute_commissions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.distribute_commissions(uuid) TO service_role;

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

  -- Activation reversal (nine-risk audit 2027-01-01): self_cashback is 0
  -- by owner rule, so no cashback row exists to key on. Deactivate only
  -- when this very order activated the buyer and no other delivered
  -- order remains; manually activated accounts are never touched.
  if exists (select 1 from public.profiles
              where id = o.user_id and activated_by_order_id = o.id)
     and not exists (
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
