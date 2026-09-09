ALTER TABLE public.commission_settings DISABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can manage commission settings" ON public.commission_settings;
DROP POLICY IF EXISTS "Authenticated users can read commission settings" ON public.commission_settings;

REVOKE ALL ON public.commission_settings FROM anon;
REVOKE ALL ON public.commission_settings FROM authenticated;

GRANT SELECT ON public.commission_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commission_settings TO service_role;

ALTER TABLE public.commission_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage commission settings"
ON public.commission_settings
FOR ALL
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::public.app_role))
WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Authenticated users can read commission settings"
ON public.commission_settings
FOR SELECT
TO authenticated
USING (true);