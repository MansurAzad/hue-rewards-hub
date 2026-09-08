CREATE TABLE public.commission_settings (
  key text PRIMARY KEY,
  value numeric NOT NULL,
  description text NOT NULL DEFAULT '',
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT ON public.commission_settings TO authenticated;
GRANT ALL ON public.commission_settings TO service_role;

ALTER TABLE public.commission_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage commission settings"
  ON public.commission_settings
  FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Authenticated users can read commission settings"
  ON public.commission_settings
  FOR SELECT
  TO authenticated
  USING (true);

INSERT INTO public.commission_settings (key, value, description) VALUES
  ('self_cashback', 100, 'Buyer gets this fixed amount credited to wallet on first delivered order and account activation'),
  ('level1_percent', 10, 'Level 1 referrer earns this percentage of the order total'),
  ('level2_fixed', 50, 'Level 2 fixed referral bonus (৳)'),
  ('level3_fixed', 40, 'Level 3 fixed referral bonus (৳)'),
  ('level4_fixed', 30, 'Level 4 fixed referral bonus (৳)'),
  ('level5_fixed', 25, 'Level 5 fixed referral bonus (৳)'),
  ('level6_fixed', 20, 'Level 6 fixed referral bonus (৳)'),
  ('level7_fixed', 15, 'Level 7 fixed referral bonus (৳)'),
  ('level8_fixed', 10, 'Level 8 fixed referral bonus (৳)'),
  ('max_levels', 8, 'Maximum referral levels to pay bonuses'),
  ('withdrawal_min', 100, 'Minimum withdrawal request amount (৳)')
ON CONFLICT (key) DO NOTHING;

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
  buyer_name text;
  cfg record;
  fixed numeric[];
  max_lv int;
  self_cash numeric(12,2);
  lv1_pct numeric(5,2);
begin
  select * into o from public.orders where id = _order_id for update;
  if o is null or o.commissions_paid then return; end if;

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

  select full_name into buyer_name from public.profiles where id = o.user_id;

  -- activate buyer + self cashback (only once, when first order is delivered)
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
      amt := round(o.total * (lv1_pct / 100), 2);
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