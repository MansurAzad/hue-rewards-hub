-- Splash/flash animation toggle (owner request 2027-01-01): the leaf/bird
-- splash stays OFF by default and the shop opens directly. The admin can
-- turn it on from Settings ("show_splash"). Insert-only: re-running this
-- migration never overwrites the owner's later choice.
insert into public.site_settings (key, value)
values ('show_splash', '0')
on conflict (key) do nothing;
