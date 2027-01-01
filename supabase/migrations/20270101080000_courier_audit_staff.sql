-- CARTIVA MART step 5 (owner decision 2027-01-01 15:54 Dhaka):
--  a) Courier / COD reconciliation fields on orders: courier name,
--     tracking id, amount the courier collected from the customer, and
--     amount actually received back from the courier (with date/note).
--  b) Admin audit log: who did what in the panel (written server-side).
--  c) Staff role: below admin. Staff can work orders/products/stock/
--     reviews/notifications/courier info, but cannot touch money
--     (wallet, withdrawals, transactions, coupons), roles, or settings.
--     Enforced in server functions; RLS here only grants staff READ on
--     the operational tables (never wallet/withdrawals/coupons).
-- Idempotent.

ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'staff';

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS courier_name text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS courier_tracking text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS cod_collected numeric(12,2),
  ADD COLUMN IF NOT EXISTS cod_received numeric(12,2),
  ADD COLUMN IF NOT EXISTS cod_received_at timestamptz,
  ADD COLUMN IF NOT EXISTS cod_note text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS public.admin_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_email text NOT NULL DEFAULT '',
  actor_role text NOT NULL DEFAULT '',
  action text NOT NULL,
  entity text NOT NULL DEFAULT '',
  entity_id text NOT NULL DEFAULT '',
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx
  ON public.admin_audit_log (created_at DESC);

ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.admin_audit_log TO authenticated;
GRANT ALL ON TABLE public.admin_audit_log TO service_role;
DROP POLICY IF EXISTS "admin read audit log" ON public.admin_audit_log;
CREATE POLICY "admin read audit log" ON public.admin_audit_log
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Staff read-only policies (role compared as text so this migration can
-- run in the same transaction that adds the enum value).
DO $do$
declare t text;
begin
  foreach t in array array[
    'products','orders','order_items','profiles','product_groups',
    'product_reviews','notifications','order_status_history'
  ] loop
    execute format('DROP POLICY IF EXISTS "staff read %1$s" ON public.%1$I', t);
    execute format(
      'CREATE POLICY "staff read %1$s" ON public.%1$I FOR SELECT TO authenticated '
      || 'USING (exists (select 1 from public.user_roles '
      || 'where user_id = auth.uid() and role::text = ''staff''))', t);
  end loop;
end
$do$;
