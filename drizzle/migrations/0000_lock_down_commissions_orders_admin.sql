-- 1) Commission payout: server-only, delivered orders only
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
begin
  select * into o from public.orders where id = _order_id for update;
  if o is null or o.commissions_paid then return; end if;
  if o.status is distinct from 'delivered' then return; end if;

  select
    coalesce(max(case when key = 'self_cashback' then value end), 100) as self_cashback,
    coalesce(max(case when key = 'level1_percent' then value end), 10) as level1_percent,
    coalesce(max(case when key = 'max_levels' then value end), 8) as max_levels,
    array[
      coalesce(max(case when key = 'level2_fixed' then value end), 50),
      coalesce(max(case when key = 'level3_fixed' then value end), 40),
      coalesce(max(case when key = 'level4_fixed' then value end), 30),
      coalesce(max(case when key = 'level5_fixed' then value end), 25),
      coalesce(max(case when key = 'level6_fixed' then value end), 20),
      coalesce(max(case when key = 'level7_fixed' then value end), 15),
      coalesce(max(case when key = 'level8_fixed' then value end), 10)
    ] as fixed_values
  into cfg
  from public.commission_settings;

  self_cash := coalesce(cfg.self_cashback, 100);
  lv1_pct := coalesce(cfg.level1_percent, 10);
  max_lv := least(greatest(coalesce(cfg.max_levels, 8), 1), 10);
  fixed := coalesce(cfg.fixed_values, array[50,40,30,25,20,15,10]::numeric[]);

  base := greatest(coalesce(nullif(o.subtotal, 0), o.total) - coalesce(o.discount, 0), 0);

  select full_name into buyer_name from public.profiles where id = o.user_id;

  update public.profiles
    set is_active = true,
        wallet_balance = wallet_balance + self_cash
    where id = o.user_id and is_active = false;

  insert into public.wallet_transactions (user_id, amount, kind, order_id, description)
  values (o.user_id, self_cash, 'purchase_cashback', o.id, 'নিজের কেনাকাটার ক্যাশব্যাক')
  on conflict do nothing;

  select referred_by into upline from public.profiles where id = o.user_id;
  lvl := 1;
  while upline is not null and lvl <= max_lv loop
    if lvl = 1 then
      amt := round(base * (lv1_pct / 100), 2);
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

-- 2) Customers can no longer write orders directly; the server creates and cancels them
DROP POLICY IF EXISTS "own orders update" ON public.orders;
DROP POLICY IF EXISTS "own orders insert" ON public.orders;
REVOKE INSERT, UPDATE ON public.orders FROM anon;

-- 3) No admin role from a claimed email at sign-up
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  code text;
  ref_code text;
  ref_id uuid;
begin
  loop
    code := upper(substr(md5(random()::text), 1, 7));
    exit when not exists (select 1 from public.profiles p where p.referral_code = code);
  end loop;

  ref_code := nullif(trim(new.raw_user_meta_data ->> 'referral_code'), '');
  if ref_code is not null then
    select p.id into ref_id from public.profiles p where upper(p.referral_code) = upper(ref_code);
  end if;

  insert into public.profiles (id, full_name, phone, email, referral_code, referred_by)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_user_meta_data ->> 'phone', ''),
    coalesce(new.email, ''),
    code,
    ref_id
  );

  insert into public.user_roles (user_id, role)
  values (new.id, 'user'::public.app_role)
  on conflict do nothing;

  return new;
end;
$function$;