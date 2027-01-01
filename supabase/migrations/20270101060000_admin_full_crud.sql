-- ============================================================================
-- CARTIVA MART — admin full CRUD (owner order 2027-01-01)
-- Idempotent: CREATE OR REPLACE functions, drop/create policies.
--
-- Money/stock-touching admin actions are single-transaction RPCs
-- (service_role only; a signed-in caller must be an admin), so the panel
-- can never half-apply an edit:
--   * admin_create_order        manual order, stock decremented atomically
--   * admin_update_order        customer info / note / delivery charge
--   * admin_set_order_items     item add/remove/qty/price, pending/confirmed
--                               only, stock delta + totals recomputed
--   * admin_delete_order        hard delete of a fully-reconciled cancelled
--                               order only (anything else must cancel first)
--   * admin_void_wallet_tx      void a manual adjustment by reversal entry;
--                               commission/cashback/reversal/withdrawal rows
--                               can never be voided here (order cancel is
--                               the only commission-reversal path)
--   * admin_create_withdrawal   manual pending withdrawal (hold model: the
--                               wallet is debited on approve, exactly like a
--                               user request, so approve can never double-pay)
--   * admin_update_withdrawal   pending only, hold re-checked
--   * admin_delete_withdrawal   pending only, hold released
-- Plus admin-read RLS for notifications/addresses/wishlists so the panel
-- lists load with the admin JWT like the other sections.
-- Commission rules (340, package-only, inactive compression) untouched.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Admin read policies for the newly listed tables.
-- ----------------------------------------------------------------------------
drop policy if exists "admin read notifications" on public.notifications;
create policy "admin read notifications"
  on public.notifications for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

drop policy if exists "admin read addresses" on public.addresses;
create policy "admin read addresses"
  on public.addresses for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

drop policy if exists "admin read wishlists" on public.wishlists;
create policy "admin read wishlists"
  on public.wishlists for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

grant select on public.notifications, public.addresses, public.wishlists
  to authenticated;

-- ----------------------------------------------------------------------------
-- 1. Manual order create. Mirrors place_order's stock/price rules (server
--    prices, row locks in id order, commission snapshot per item) but the
--    admin may set the delivery charge explicitly and the customer
--    anti-spam caps do not apply to a deliberate admin entry. No coupon:
--    a manual discount is entered by editing item prices / delivery.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_order(
  _user_id uuid,
  _name text,
  _phone text,
  _address text,
  _note text,
  _inside_dhaka boolean,
  _delivery_charge numeric,
  _items jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  line record;
  prod record;
  cfg record;
  subtotal_v numeric(12,2) := 0;
  delivery_v numeric(12,2);
  total_v numeric(12,2);
  new_order uuid;
  changed int;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন ম্যানুয়াল অর্ডার তৈরি করতে পারবেন';
  end if;
  if not exists (select 1 from public.profiles where id = _user_id) then
    raise exception 'ইউজার পাওয়া যায়নি — তালিকা থেকে ইউজার বেছে নিন';
  end if;
  if coalesce(trim(_name), '') = '' then raise exception 'ক্রেতার নাম লিখুন'; end if;
  if coalesce(trim(_phone), '') = '' then raise exception 'মোবাইল নম্বর লিখুন'; end if;
  if coalesce(trim(_address), '') = '' then raise exception 'ঠিকানা লিখুন'; end if;
  if _items is null or jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 then
    raise exception 'কমপক্ষে একটি পণ্য বেছে নিন';
  end if;
  if _delivery_charge is not null and (_delivery_charge < 0 or _delivery_charge > 100000) then
    raise exception 'সঠিক ডেলিভারি চার্জ দিন';
  end if;

  for line in
    select (e ->> 'id')::uuid as pid,
           least(sum(greatest(floor(coalesce((e ->> 'quantity')::numeric, 0)), 0)), 99)::int as qty
      from jsonb_array_elements(_items) e
     group by (e ->> 'id')::uuid
     order by pid
  loop
    if line.qty < 1 then raise exception 'পণ্যের পরিমাণ সঠিক নয়'; end if;
    select id, name, price, stock into prod
      from public.products where id = line.pid for update;
    if prod is null then raise exception 'বেছে নেওয়া কোনো পণ্য পাওয়া যায়নি'; end if;
    if prod.stock < line.qty then
      raise exception '"%" এর পর্যাপ্ত স্টক নেই (বাকি %)', prod.name, prod.stock;
    end if;
    subtotal_v := subtotal_v + prod.price * line.qty;
  end loop;

  if _delivery_charge is not null then
    delivery_v := round(_delivery_charge, 2);
  else
    select
      coalesce(max(case when key = 'delivery_charge_dhaka' then value end), 60) as dhaka,
      coalesce(max(case when key = 'delivery_charge_outside' then value end), 120) as outside,
      coalesce(max(case when key = 'free_delivery_min' then value end), 0) as free_min
    into cfg from public.commission_settings;
    delivery_v := case
      when cfg.free_min > 0 and subtotal_v >= cfg.free_min then 0
      when coalesce(_inside_dhaka, true) then cfg.dhaka
      else cfg.outside end;
  end if;

  total_v := greatest(0, subtotal_v + delivery_v);

  insert into public.orders (
    user_id, customer_name, phone, address, subtotal, delivery_charge,
    discount, coupon_code, note, is_inside_dhaka, total)
  values (
    _user_id, trim(_name), trim(_phone), trim(_address), subtotal_v,
    delivery_v, 0, '', coalesce(_note, ''), coalesce(_inside_dhaka, true),
    total_v)
  returning id into new_order;

  for line in
    select (e ->> 'id')::uuid as pid,
           least(sum(greatest(floor(coalesce((e ->> 'quantity')::numeric, 0)), 0)), 99)::int as qty
      from jsonb_array_elements(_items) e
     group by (e ->> 'id')::uuid
     order by pid
  loop
    select name, price, commission_enabled into prod
      from public.products where id = line.pid;
    update public.products set stock = stock - line.qty, updated_at = now()
     where id = line.pid and stock >= line.qty;
    get diagnostics changed = row_count;
    if changed = 0 then
      raise exception '"%" এর পর্যাপ্ত স্টক নেই', prod.name;
    end if;
    insert into public.order_items
      (order_id, product_id, product_name, quantity, unit_price, commission_enabled)
    values (new_order, line.pid, prod.name, line.qty, prod.price,
            coalesce(prod.commission_enabled, false));
  end loop;

  insert into public.order_status_history (order_id, status, note, changed_by)
  values (new_order, 'pending', 'অ্যাডমিন ম্যানুয়াল অর্ডার তৈরি করেছেন', auth.uid());
  insert into public.notifications (user_id, title, body, link)
  values (_user_id, 'অর্ডার সফল হয়েছে',
          'আপনার অর্ডার (৳' || total_v || ') গ্রহণ করা হয়েছে। শীঘ্রই কনফার্ম করা হবে।',
          '/orders/' || new_order);

  return jsonb_build_object(
    'order_id', new_order, 'total', total_v, 'subtotal', subtotal_v,
    'delivery', delivery_v);
end;
$function$;
REVOKE ALL ON FUNCTION public.admin_create_order(uuid, text, text, text, text, boolean, numeric, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_order(uuid, text, text, text, text, boolean, numeric, jsonb) TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Order info edit. Name/phone/address/note may be corrected in any
--    status (they do not move money); the delivery charge — and therefore
--    the total — may only change before delivery/cancellation.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_order(
  _order_id uuid,
  _name text,
  _phone text,
  _address text,
  _note text,
  _inside_dhaka boolean,
  _delivery_charge numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  o record;
  delivery_v numeric(12,2);
  total_v numeric(12,2);
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন অর্ডার edit করতে পারবেন';
  end if;
  select * into o from public.orders where id = _order_id for update;
  if o is null then raise exception 'অর্ডার পাওয়া যায়নি'; end if;
  if coalesce(trim(_name), '') = '' then raise exception 'ক্রেতার নাম লিখুন'; end if;
  if coalesce(trim(_phone), '') = '' then raise exception 'মোবাইল নম্বর লিখুন'; end if;
  if coalesce(trim(_address), '') = '' then raise exception 'ঠিকানা লিখুন'; end if;
  if _delivery_charge is null or _delivery_charge < 0 or _delivery_charge > 100000 then
    raise exception 'সঠিক ডেলিভারি চার্জ দিন';
  end if;
  delivery_v := round(_delivery_charge, 2);
  if delivery_v <> o.delivery_charge and o.status not in ('pending', 'confirmed', 'shipped') then
    raise exception 'ডেলিভারি/বাতিল হওয়া অর্ডারের ডেলিভারি চার্জ বদলানো যাবে না (হিসাব ভেঙে যাবে)';
  end if;
  total_v := greatest(0, o.subtotal + delivery_v - o.discount);

  perform set_config('cartiva.admin_crud', '1', true);
  update public.orders
     set customer_name = trim(_name), phone = trim(_phone),
         address = trim(_address), note = coalesce(_note, ''),
         is_inside_dhaka = coalesce(_inside_dhaka, o.is_inside_dhaka),
         delivery_charge = delivery_v, total = total_v, updated_at = now()
   where id = _order_id;

  insert into public.order_status_history (order_id, status, note, changed_by)
  values (_order_id, o.status, 'অ্যাডমিন অর্ডারের তথ্য edit করেছেন', auth.uid());

  return jsonb_build_object('order_id', _order_id, 'total', total_v);
end;
$function$;
REVOKE ALL ON FUNCTION public.admin_update_order(uuid, text, text, text, text, boolean, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_order(uuid, text, text, text, text, boolean, numeric) TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Replace an order's items (add / remove / quantity / unit price) in one
--    transaction. Pending/confirmed only: once shipped/delivered/cancelled
--    the stock and commission snapshot must stay as they were. Stock moves
--    by the per-product delta; a product already on the order keeps its
--    original commission_enabled snapshot, a newly added product takes the
--    product's current flag. Coupon discount is recomputed from the coupon
--    when it still exists, otherwise capped at the new subtotal.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_order_items(
  _order_id uuid,
  _items jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  o record;
  line record;
  prod record;
  cpn record;
  subtotal_v numeric(12,2) := 0;
  discount_v numeric(12,2);
  total_v numeric(12,2);
  old_qty int;
  delta int;
  snap boolean;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন অর্ডারের পণ্য edit করতে পারবেন';
  end if;
  select * into o from public.orders where id = _order_id for update;
  if o is null then raise exception 'অর্ডার পাওয়া যায়নি'; end if;
  if o.status not in ('pending', 'confirmed') then
    raise exception 'শুধু পেন্ডিং/কনফার্ম অর্ডারের পণ্য বদলানো যাবে — ডেলিভারি/বাতিল অর্ডারে স্টক ও কমিশনের হিসাব ভেঙে যাবে';
  end if;
  if _items is null or jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 then
    raise exception 'অর্ডারে কমপক্ষে একটি পণ্য রাখুন — পুরো অর্ডার সরাতে বাতিল করুন';
  end if;

  -- Lock every product touched (old or new lines) in id order.
  perform 1 from public.products p
   where p.id in (
     select product_id from public.order_items
      where order_id = _order_id and product_id is not null
     union
     select (e ->> 'product_id')::uuid from jsonb_array_elements(_items) e
   )
   order by p.id
   for update;

  -- Validate new lines and move stock by delta (new qty - old qty).
  for line in
    select (e ->> 'product_id')::uuid as pid,
           sum(greatest(floor(coalesce((e ->> 'quantity')::numeric, 0)), 0))::int as qty,
           max(round(coalesce((e ->> 'unit_price')::numeric, -1), 2)) as price
      from jsonb_array_elements(_items) e
     group by (e ->> 'product_id')::uuid
     order by pid
  loop
    if line.qty < 1 or line.qty > 99 then
      raise exception 'প্রতিটি পণ্যের পরিমাণ ১-৯৯ এর মধ্যে দিন';
    end if;
    if line.price is null or line.price < 0 or line.price > 10000000 then
      raise exception 'প্রতিটি পণ্যের সঠিক দাম দিন';
    end if;
    select id, name, stock, commission_enabled into prod
      from public.products where id = line.pid;
    if prod is null then raise exception 'বেছে নেওয়া কোনো পণ্য পাওয়া যায়নি'; end if;
    select coalesce(sum(quantity), 0) into old_qty
      from public.order_items where order_id = _order_id and product_id = line.pid;
    delta := line.qty - old_qty;
    if delta > 0 and prod.stock < delta then
      raise exception '"%" এর পর্যাপ্ত স্টক নেই (বাকি %)', prod.name, prod.stock;
    end if;
    subtotal_v := subtotal_v + line.price * line.qty;
  end loop;

  -- Products removed from the order give their stock back.
  for line in
    select oi.product_id as pid, sum(oi.quantity)::int as qty
      from public.order_items oi
     where oi.order_id = _order_id and oi.product_id is not null
       and not exists (
         select 1 from jsonb_array_elements(_items) e
          where (e ->> 'product_id')::uuid = oi.product_id)
     group by oi.product_id
  loop
    update public.products
       set stock = stock + line.qty, updated_at = now()
     where id = line.pid;
  end loop;

  -- Apply deltas for kept/added products, then rewrite the lines keeping
  -- each existing product's commission snapshot.
  for line in
    select (e ->> 'product_id')::uuid as pid,
           sum(greatest(floor(coalesce((e ->> 'quantity')::numeric, 0)), 0))::int as qty,
           max(round(coalesce((e ->> 'unit_price')::numeric, -1), 2)) as price
      from jsonb_array_elements(_items) e
     group by (e ->> 'product_id')::uuid
     order by pid
  loop
    select coalesce(sum(quantity), 0) into old_qty
      from public.order_items where order_id = _order_id and product_id = line.pid;
    delta := line.qty - old_qty;
    if delta <> 0 then
      update public.products
         set stock = stock - delta, updated_at = now()
       where id = line.pid;
    end if;
  end loop;

  -- Snapshot map before deleting the old lines.
  create temporary table if not exists _admin_item_snap (
    product_id uuid primary key, commission_enabled boolean
  ) on commit drop;
  delete from _admin_item_snap;
  insert into _admin_item_snap
    select product_id, bool_or(commission_enabled)
      from public.order_items
     where order_id = _order_id and product_id is not null
     group by product_id;

  delete from public.order_items where order_id = _order_id;

  for line in
    select (e ->> 'product_id')::uuid as pid,
           sum(greatest(floor(coalesce((e ->> 'quantity')::numeric, 0)), 0))::int as qty,
           max(round(coalesce((e ->> 'unit_price')::numeric, -1), 2)) as price
      from jsonb_array_elements(_items) e
     group by (e ->> 'product_id')::uuid
     order by pid
  loop
    select name, commission_enabled into prod from public.products where id = line.pid;
    select commission_enabled into snap from _admin_item_snap where product_id = line.pid;
    insert into public.order_items
      (order_id, product_id, product_name, quantity, unit_price, commission_enabled)
    values (_order_id, line.pid, prod.name, line.qty, line.price,
            coalesce(snap, prod.commission_enabled, false));
  end loop;

  -- Discount: recompute from the coupon if it still exists (its used_count
  -- does not change — the order already consumed one use), else keep the
  -- old discount capped at the new subtotal.
  discount_v := least(o.discount, subtotal_v);
  if coalesce(o.coupon_code, '') <> '' then
    select * into cpn from public.coupons where code = o.coupon_code;
    if cpn is not null then
      discount_v := least(
        case when cpn.discount_type = 'percent'
             then round(subtotal_v * cpn.value / 100, 2)
             else cpn.value end,
        subtotal_v);
    end if;
  end if;

  total_v := greatest(0, subtotal_v + o.delivery_charge - discount_v);
  perform set_config('cartiva.admin_crud', '1', true);
  update public.orders
     set subtotal = subtotal_v, discount = discount_v, total = total_v,
         updated_at = now()
   where id = _order_id;

  insert into public.order_status_history (order_id, status, note, changed_by)
  values (_order_id, o.status, 'অ্যাডমিন অর্ডারের পণ্য edit করেছেন', auth.uid());

  return jsonb_build_object(
    'order_id', _order_id, 'subtotal', subtotal_v,
    'discount', discount_v, 'total', total_v);
end;
$function$;
REVOKE ALL ON FUNCTION public.admin_set_order_items(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_order_items(uuid, jsonb) TO service_role;

-- ----------------------------------------------------------------------------
-- 4. Hard-delete an order only when it is cancelled AND fully reconciled
--    (stock restored, commission reversed, coupon released). Anything else
--    must go through cancel + repair first, so no money/stock is orphaned.
--    Items/history cascade; wallet ledger rows keep their amounts with
--    order_id set null by the FK, so the ledger still balances.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_delete_order(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  o record;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন অর্ডার মুছতে পারবেন';
  end if;
  select * into o from public.orders where id = _order_id for update;
  if o is null then raise exception 'অর্ডার পাওয়া যায়নি'; end if;
  if o.status <> 'cancelled' then
    raise exception 'চলমান/ডেলিভারি অর্ডার মোছা যাবে না — আগে বাতিল করুন, তারপর মুছুন';
  end if;
  if not o.stock_restored or o.commissions_paid
     or (coalesce(o.coupon_code, '') <> '' and not o.coupon_released) then
    raise exception 'বাতিলের মেরামত (স্টক/কমিশন/কুপন ফেরত) বাকি আছে — আগে "মেরামত আবার চেষ্টা" চাপুন, তারপর মুছুন';
  end if;
  delete from public.orders where id = _order_id;
  return jsonb_build_object('order_id', _order_id, 'deleted', true);
end;
$function$;
REVOKE ALL ON FUNCTION public.admin_delete_order(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_order(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. Void a manual wallet adjustment by writing the opposite ledger entry.
--    Commission/cashback/reversal/withdrawal rows are never voided here:
--    commission is reversed only by cancelling its order, and a withdrawal
--    debit belongs to a processed withdrawal. A row already voided, or a
--    void entry itself, cannot be voided again.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_void_wallet_tx(
  _tx_id uuid,
  _reason text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  tx record;
  bal numeric;
  new_id uuid;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন লেনদেন বাতিল করতে পারবেন';
  end if;
  if coalesce(trim(_reason), '') = '' then raise exception 'বাতিলের কারণ লিখুন'; end if;

  select * into tx from public.wallet_transactions where id = _tx_id for update;
  if tx is null then raise exception 'লেনদেন পাওয়া যায়নি'; end if;
  if tx.kind in ('referral', 'purchase_cashback', 'reversal') then
    raise exception 'কমিশন/ক্যাশব্যাক লেনদেন এখান থেকে বাতিল করা যাবে না — সংশ্লিষ্ট অর্ডার বাতিল করলে কমিশন নিজে থেকে ফেরত যাবে';
  end if;
  if tx.kind = 'withdrawal' then
    raise exception 'উত্তোলনের লেনদেন বাতিল করা যাবে না — টাকা ফেরত দিতে হলে ওয়ালেট সমন্বয়ে যোগ করুন';
  end if;
  if tx.kind <> 'adjustment' then
    raise exception 'শুধু ম্যানুয়াল সমন্বয় (adjustment) লেনদেন বাতিল করা যাবে';
  end if;
  if tx.reverses_transaction_id is not null then
    raise exception 'এটি নিজেই একটি বাতিলের (void) এন্ট্রি — আবার বাতিল করা যাবে না';
  end if;
  if exists (select 1 from public.wallet_transactions
              where reverses_transaction_id = _tx_id) then
    raise exception 'এই লেনদেনটি আগেই বাতিল করা হয়েছে';
  end if;

  select wallet_balance into bal from public.profiles where id = tx.user_id for update;
  if bal is null then raise exception 'ইউজার পাওয়া যায়নি'; end if;
  if bal - tx.amount < 0 then
    raise exception 'বাতিল করলে ব্যালেন্স ঋণাত্মক হয়ে যাবে (বর্তমান ৳%) — আগে ব্যালেন্স ঠিক করুন', bal;
  end if;

  update public.profiles
     set wallet_balance = wallet_balance - tx.amount
   where id = tx.user_id;
  insert into public.wallet_transactions
    (user_id, amount, kind, description, reverses_transaction_id)
  values (tx.user_id, -tx.amount, 'adjustment',
          'বাতিল (void): ' || left(trim(_reason), 150), _tx_id)
  returning id into new_id;
  insert into public.notifications (user_id, title, body, link)
  values (tx.user_id, 'ওয়ালেট লেনদেন বাতিল',
          '৳' || tx.amount || ' টাকার একটি সমন্বয় বাতিল করা হয়েছে — ' || left(trim(_reason), 150),
          '/dashboard');

  return jsonb_build_object('tx_id', _tx_id, 'void_tx_id', new_id,
                            'balance', bal - tx.amount);
end;
$function$;
REVOKE ALL ON FUNCTION public.admin_void_wallet_tx(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_void_wallet_tx(uuid, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 6. Manual withdrawal create/edit/delete. Same hold model as user
--    requests: pending holds the amount, approve debits the wallet, reject
--    or delete releases the hold — so editing/deleting a pending row can
--    never unbalance the wallet. Admin create bypasses the active-account
--    and minimum-amount rules (deliberate admin entry) but never the
--    balance-minus-holds check.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_withdrawal(
  _user_id uuid,
  _amount numeric,
  _method text,
  _account_number text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  p record;
  held numeric;
  new_id uuid;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন ম্যানুয়াল উত্তোলন তৈরি করতে পারবেন';
  end if;
  if _amount is null or _amount <= 0 or _amount > 10000000 then
    raise exception 'সঠিক পরিমাণ দিন';
  end if;
  if _method not in ('bkash', 'nagad', 'rocket') then
    raise exception 'পেমেন্ট মাধ্যম নির্বাচন করুন';
  end if;
  if _account_number !~ '^01[3-9][0-9]{8}$' then
    raise exception 'সঠিক অ্যাকাউন্ট নম্বর দিন';
  end if;
  select wallet_balance into p from public.profiles where id = _user_id for update;
  if p is null then raise exception 'ইউজার পাওয়া যায়নি'; end if;
  select coalesce(sum(amount), 0) into held
    from public.withdrawals where user_id = _user_id and status = 'pending';
  if _amount > p.wallet_balance - held then
    raise exception 'পর্যাপ্ত ব্যালেন্স নেই (ব্যালেন্স ৳%, পেন্ডিং উত্তোলনে আটকে আছে ৳%)',
      p.wallet_balance, held;
  end if;
  insert into public.withdrawals (user_id, amount, method, account_number)
  values (_user_id, round(_amount, 2), _method, _account_number)
  returning id into new_id;
  insert into public.notifications (user_id, title, body, link)
  values (_user_id, 'উত্তোলন রিকোয়েস্ট তৈরি হয়েছে',
          '৳' || round(_amount, 2) || ' টাকার উত্তোলন রিকোয়েস্ট (' || _method || ' · ' || _account_number || ') পেন্ডিং আছে।',
          '/dashboard');
  return new_id;
end;
$function$;
REVOKE ALL ON FUNCTION public.admin_create_withdrawal(uuid, numeric, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_withdrawal(uuid, numeric, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_update_withdrawal(
  _withdrawal_id uuid,
  _amount numeric,
  _method text,
  _account_number text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  wd record;
  bal numeric;
  held numeric;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন উত্তোলন edit করতে পারবেন';
  end if;
  if _amount is null or _amount <= 0 or _amount > 10000000 then
    raise exception 'সঠিক পরিমাণ দিন';
  end if;
  if _method not in ('bkash', 'nagad', 'rocket') then
    raise exception 'পেমেন্ট মাধ্যম নির্বাচন করুন';
  end if;
  if _account_number !~ '^01[3-9][0-9]{8}$' then
    raise exception 'সঠিক অ্যাকাউন্ট নম্বর দিন';
  end if;
  select * into wd from public.withdrawals where id = _withdrawal_id for update;
  if wd is null then raise exception 'উত্তোলন রিকোয়েস্ট পাওয়া যায়নি'; end if;
  if wd.status <> 'pending' then
    raise exception 'প্রসেস হয়ে যাওয়া উত্তোলন edit করা যাবে না';
  end if;
  select wallet_balance into bal from public.profiles where id = wd.user_id for update;
  select coalesce(sum(amount), 0) into held
    from public.withdrawals
   where user_id = wd.user_id and status = 'pending' and id <> _withdrawal_id;
  if _amount > bal - held then
    raise exception 'পর্যাপ্ত ব্যালেন্স নেই (ব্যালেন্স ৳%, অন্য পেন্ডিং উত্তোলনে আটকে আছে ৳%)',
      bal, held;
  end if;
  perform set_config('cartiva.admin_crud', '1', true);
  update public.withdrawals
     set amount = round(_amount, 2), method = _method,
         account_number = _account_number
   where id = _withdrawal_id and status = 'pending';
  return jsonb_build_object('withdrawal_id', _withdrawal_id,
                            'amount', round(_amount, 2));
end;
$function$;
REVOKE ALL ON FUNCTION public.admin_update_withdrawal(uuid, numeric, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_withdrawal(uuid, numeric, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_delete_withdrawal(_withdrawal_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  wd record;
begin
  if auth.uid() is not null and not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'শুধু অ্যাডমিন উত্তোলন মুছতে পারবেন';
  end if;
  select * into wd from public.withdrawals where id = _withdrawal_id for update;
  if wd is null then raise exception 'উত্তোলন রিকোয়েস্ট পাওয়া যায়নি'; end if;
  if wd.status <> 'pending' then
    raise exception 'প্রসেস হয়ে যাওয়া উত্তোলন মোছা যাবে না — হিসাবের রেকর্ড হিসেবে থাকবে';
  end if;
  -- Pending rows never debited the wallet (hold only), so deleting simply
  -- releases the hold; no wallet movement is needed or made.
  delete from public.withdrawals where id = _withdrawal_id;
  insert into public.notifications (user_id, title, body, link)
  values (wd.user_id, 'উত্তোলন রিকোয়েস্ট বাতিল',
          '৳' || wd.amount || ' টাকার পেন্ডিং উত্তোলন রিকোয়েস্টটি মুছে ফেলা হয়েছে। টাকা ওয়ালেটেই আছে।',
          '/dashboard');
  return jsonb_build_object('withdrawal_id', _withdrawal_id, 'deleted', true);
end;
$function$;
REVOKE ALL ON FUNCTION public.admin_delete_withdrawal(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_withdrawal(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 7. Guard triggers: the P0 lockdown made order/withdrawal money columns
--    immutable for everyone. Admin CRUD needs a narrow, deliberate door:
--    only a transaction that set cartiva.admin_crud (the three RPCs above,
--    service_role only, admin-checked) may change money columns. Status
--    transitions and commissions_paid rules stay enforced for everyone,
--    and direct table writes from the app remain blocked as before.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_order_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
begin
  if coalesce(current_setting('cartiva.admin_crud', true), '') <> '1' then
    if NEW.user_id is distinct from OLD.user_id
       or NEW.subtotal is distinct from OLD.subtotal
       or NEW.total is distinct from OLD.total
       or NEW.discount is distinct from OLD.discount
       or NEW.delivery_charge is distinct from OLD.delivery_charge then
      raise exception 'order money columns are immutable';
    end if;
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

CREATE OR REPLACE FUNCTION public.guard_withdrawal_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
begin
  if coalesce(current_setting('cartiva.admin_crud', true), '') <> '1' then
    if NEW.amount is distinct from OLD.amount or NEW.user_id is distinct from OLD.user_id then
      raise exception 'withdrawal amount/owner are immutable';
    end if;
  end if;
  if NEW.status is distinct from OLD.status
     and not (OLD.status = 'pending' and NEW.status in ('approved', 'rejected')) then
    raise exception 'invalid withdrawal status transition % -> %', OLD.status, NEW.status;
  end if;
  return NEW;
end;
$$;
