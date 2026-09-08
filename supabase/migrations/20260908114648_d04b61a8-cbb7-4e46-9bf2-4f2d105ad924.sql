DROP POLICY IF EXISTS "Admins can manage commission settings" ON public.commission_settings;
DROP POLICY IF EXISTS "Authenticated users can read commission settings" ON public.commission_settings;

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