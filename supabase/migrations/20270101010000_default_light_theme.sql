-- Owner decision 2027-01-01: site opens in light mode by default.
-- Visitors who picked their own theme keep it (browser storage);
-- this only changes the admin Settings default for new visitors.
insert into public.site_settings (key, value, updated_at)
values ('default_theme', 'light', now())
on conflict (key) do update
  set value = excluded.value, updated_at = now();
