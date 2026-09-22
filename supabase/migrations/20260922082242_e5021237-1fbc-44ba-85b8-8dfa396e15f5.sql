INSERT INTO public.profiles (id, full_name, phone, email, referral_code)
SELECT u.id,
       coalesce(u.raw_user_meta_data ->> 'full_name', ''),
       coalesce(u.raw_user_meta_data ->> 'phone', ''),
       coalesce(u.email, ''),
       upper(substr(md5(u.id::text || clock_timestamp()::text), 1, 7))
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id);

INSERT INTO public.user_roles (user_id, role)
SELECT u.id, CASE WHEN lower(coalesce(u.email,'')) = 'mansurazad@gmail.com' THEN 'admin'::public.app_role ELSE 'user'::public.app_role END
FROM auth.users u
WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id)
ON CONFLICT DO NOTHING;