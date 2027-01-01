-- CARTIVA MART owner decisions 2027-01-01 15:54 Dhaka (steps 1, 2, 4):
--  1) No commission on a free / heavily discounted package: commission is
--     paid only when the paid value of commission-enabled items (discount
--     shared proportionally) is at least commission_min_paid (default
--     340 = the full 8-level total, admin-editable in Referral Rules).
--  2) One mobile number = one account: phones are normalized on write
--     (+880 / Bengali digits / spaces) and a unique partial index stops
--     duplicates. Empty phone stays allowed (owner account has none).
--     Checked live before writing: 4 profiles, no duplicate phones.
--  4) Activation unchanged: any delivered order (single included)
--     activates the account; singles still pay no commission unless the
--     owner turns the product toggle on or pays manually from the
--     Transactions tab.
-- Idempotent: insert-on-conflict-do-nothing, CREATE OR REPLACE,
-- index created only when no duplicates exist.

insert into public.commission_settings (key, value)
values ('commission_min_paid', 340)
on conflict (key) do nothing;

CREATE OR REPLACE FUNCTION public.normalize_bd_phone(_raw text)
 RETURNS text
 LANGUAGE sql IMMUTABLE
AS $function$
  select case
    when s like '+880%' then '0' || substr(s, 5)
    when s like '8801%' then '0' || substr(s, 4)
    else s end
  from (
    select regexp_replace(
      translate(coalesce(_raw, ''), '০১২৩৪৫৬৭৮৯', '0123456789'),
      '[\s\-()]', '', 'g') as s
  ) t;
$function$;

CREATE OR REPLACE FUNCTION public.profiles_normalize_phone()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.phone := public.normalize_bd_phone(new.phone);
  return new;
end;
$function$;

DROP TRIGGER IF EXISTS profiles_normalize_phone_trg ON public.profiles;
CREATE TRIGGER profiles_normalize_phone_trg
  BEFORE INSERT OR UPDATE OF phone ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_normalize_phone();

-- Normalize existing rows first (no-op when already normalized).
update public.profiles
   set phone = public.normalize_bd_phone(phone)
 where phone is distinct from public.normalize_bd_phone(phone);

DO $do$
begin
  if not exists (
    select 1 from public.profiles
     where phone ~ '^01[3-9][0-9]{8}$'
     group by phone having count(*) > 1
  ) then
    create unique index if not exists profiles_phone_unique_idx
      on public.profiles (phone)
      where phone ~ '^01[3-9][0-9]{8}$';
  end if;
end
$do$;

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
  min_paid numeric(12,2);
  pkg_subtotal numeric(12,2);
  pkg_paid numeric(12,2);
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
    coalesce(max(case when key = 'commission_min_paid' then value end), 340) as commission_min_paid,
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
  select coalesce(sum(unit_price * quantity), 0) into pkg_subtotal
    from public.order_items
   where order_id = o.id and coalesce(commission_enabled, false);
  has_commission_item := pkg_subtotal > 0;
  -- Owner decision 2027-01-01: a free / heavily discounted package must
  -- not pay commission. The discount is shared proportionally across the
  -- order; commission is paid only when what the buyer actually paid for
  -- the commission-enabled (package) items is at least commission_min_paid
  -- (default 340, the full 8-level total; admin-editable in Rules).
  -- Activation still happens either way.
  min_paid := greatest(coalesce(cfg.commission_min_paid, 340), 0);
  pkg_paid := case
    when coalesce(o.subtotal, 0) > 0
      then round(pkg_subtotal * greatest(o.subtotal - coalesce(o.discount, 0), 0) / o.subtotal, 2)
    else 0 end;
  pay_commissions := has_commission_item
    and pkg_paid >= min_paid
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
