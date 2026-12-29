-- CARTIVA MART: inactive accounts earn no commission (owner decision
-- 2026-12-29). Inactive uplines are skipped entirely: they neither get
-- paid nor occupy a level, so the next active upline moves up one level.
-- Levels stay 100/80/50/20/20/20/20/30 = max 340 per delivered order;
-- fewer than 8 active uplines means the remaining levels pay nobody.
-- Reversal is unchanged (it reverses whatever the ledger recorded).
-- Idempotent: CREATE OR REPLACE + REVOKE/GRANT only.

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
