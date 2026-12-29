-- ============================================================================
-- CARTIVA MART — reconstructed base schema (2026-12-29)
--
-- The original core tables (profiles, user_roles, products, orders,
-- order_items, wallet_transactions, withdrawals) were created directly in
-- the original hosted editor and never landed in the repo as migrations. This file rebuilds
-- them from the app code and src/integrations/supabase/types.ts so a fresh
-- database can be set up start-to-finish:
--   this file -> repo migrations in timestamp order -> P0 lockdown.
-- Idempotent: safe to run more than once.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---- app_role enum ---------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_role'
                 AND typnamespace = 'public'::regnamespace) THEN
    CREATE TYPE public.app_role AS ENUM ('admin', 'user');
  END IF;
END $$;

-- ---- profiles --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  referral_code text NOT NULL UNIQUE,
  referred_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  wallet_balance numeric(12,2) NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT false,
  avatar_url text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS profiles_referred_by_idx ON public.profiles (referred_by);

-- ---- user_roles ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
CREATE INDEX IF NOT EXISTS user_roles_user_id_idx ON public.user_roles (user_id);

-- ---- has_role (needed by later migrations' policies) -----------------------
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

-- ---- products --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT '',
  price numeric(12,2) NOT NULL DEFAULT 0,
  compare_at_price numeric(12,2),
  image_url text NOT NULL DEFAULT '',
  stock integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  is_featured boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---- orders ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_name text NOT NULL,
  phone text NOT NULL,
  address text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  total numeric(12,2) NOT NULL DEFAULT 0,
  subtotal numeric(12,2) NOT NULL DEFAULT 0,
  delivery_charge numeric(12,2) NOT NULL DEFAULT 0,
  discount numeric(12,2) NOT NULL DEFAULT 0,
  coupon_code text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  cancel_reason text NOT NULL DEFAULT '',
  is_inside_dhaka boolean NOT NULL DEFAULT true,
  commissions_paid boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_user_id_idx ON public.orders (user_id);
CREATE INDEX IF NOT EXISTS orders_status_idx ON public.orders (status);

-- ---- order_items -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  quantity integer NOT NULL DEFAULT 1,
  unit_price numeric(12,2) NOT NULL
);
CREATE INDEX IF NOT EXISTS order_items_order_id_idx ON public.order_items (order_id);

-- ---- wallet_transactions ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL,
  kind text NOT NULL,
  level integer,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  from_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wallet_transactions_user_id_idx ON public.wallet_transactions (user_id);
CREATE INDEX IF NOT EXISTS wallet_transactions_order_id_idx ON public.wallet_transactions (order_id);

-- ---- withdrawals -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.withdrawals (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL,
  method text NOT NULL,
  account_number text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS withdrawals_user_id_idx ON public.withdrawals (user_id);

-- ---- signup trigger: profile + default 'user' role -------------------------
-- Referral: signup metadata carries referral_code of the referrer
-- (src/routes/auth.tsx). Unknown/self codes are ignored, never fatal.
-- Nobody is made admin here; the first admin is set manually by the owner.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  ref_code text := upper(trim(coalesce(NEW.raw_user_meta_data ->> 'referral_code', '')));
  referrer uuid;
  new_code text;
  tries int := 0;
BEGIN
  IF ref_code <> '' THEN
    SELECT id INTO referrer FROM public.profiles
    WHERE upper(referral_code) = ref_code AND id <> NEW.id
    LIMIT 1;
  END IF;

  LOOP
    new_code := upper(substr(md5(NEW.id::text || clock_timestamp()::text || tries::text), 1, 7));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE referral_code = new_code);
    tries := tries + 1;
  END LOOP;

  INSERT INTO public.profiles (id, full_name, phone, email, referral_code, referred_by)
  VALUES (
    NEW.id,
    coalesce(NEW.raw_user_meta_data ->> 'full_name', ''),
    coalesce(NEW.raw_user_meta_data ->> 'phone', ''),
    coalesce(NEW.email, ''),
    new_code,
    referrer
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user'::public.app_role)
  ON CONFLICT (user_id, role) DO NOTHING;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ---- baseline RLS + grants (P0 lockdown tightens these further) ------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withdrawals ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, phone, avatar_url) ON public.profiles TO authenticated;
GRANT SELECT ON public.user_roles TO authenticated;
GRANT SELECT ON public.products TO anon, authenticated;
GRANT SELECT ON public.orders TO authenticated;
GRANT SELECT ON public.order_items TO authenticated;
GRANT SELECT ON public.wallet_transactions TO authenticated;
GRANT SELECT ON public.withdrawals TO authenticated;
GRANT ALL ON public.profiles, public.user_roles, public.products, public.orders,
  public.order_items, public.wallet_transactions, public.withdrawals TO service_role;

DROP POLICY IF EXISTS "base profiles own read" ON public.profiles;
CREATE POLICY "base profiles own read" ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);
DROP POLICY IF EXISTS "base profiles own safe update" ON public.profiles;
CREATE POLICY "base profiles own safe update" ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "base user_roles own read" ON public.user_roles;
CREATE POLICY "base user_roles own read" ON public.user_roles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "base products public read" ON public.products;
CREATE POLICY "base products public read" ON public.products
  FOR SELECT TO anon, authenticated USING (is_active = true);
DROP POLICY IF EXISTS "base orders own read" ON public.orders;
CREATE POLICY "base orders own read" ON public.orders
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "base order_items own read" ON public.order_items;
CREATE POLICY "base order_items own read" ON public.order_items
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o
                 WHERE o.id = order_items.order_id AND o.user_id = auth.uid()));
DROP POLICY IF EXISTS "base wallet own read" ON public.wallet_transactions;
CREATE POLICY "base wallet own read" ON public.wallet_transactions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "base withdrawals own read" ON public.withdrawals;
CREATE POLICY "base withdrawals own read" ON public.withdrawals
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
