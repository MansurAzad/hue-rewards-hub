REVOKE ALL ON public.commission_settings FROM anon;
GRANT SELECT ON public.commission_settings TO authenticated;
GRANT ALL ON public.commission_settings TO service_role;