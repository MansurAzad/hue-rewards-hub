-- CARTIVA MART — grant hardening (2026-12-29)
-- Supabase default privileges grant ALL (incl. TRUNCATE, which bypasses RLS)
-- to anon/authenticated on newly created tables. The feature migrations for
-- addresses/coupons/notifications/order_status_history/product_reviews/
-- wishlists never revoked those. This file leaves each table with exactly
-- the grants the app uses; RLS policies from those migrations stay as-is.
-- Idempotent.

REVOKE ALL ON public.addresses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.addresses TO authenticated;
GRANT ALL ON public.addresses TO service_role;

REVOKE ALL ON public.coupons FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.coupons TO authenticated;
GRANT ALL ON public.coupons TO service_role;

REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;

REVOKE ALL ON public.order_status_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_status_history TO authenticated;
GRANT ALL ON public.order_status_history TO service_role;

REVOKE ALL ON public.product_reviews FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.product_reviews TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.product_reviews TO authenticated;
GRANT ALL ON public.product_reviews TO service_role;

REVOKE ALL ON public.wishlists FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.wishlists TO authenticated;
GRANT ALL ON public.wishlists TO service_role;
