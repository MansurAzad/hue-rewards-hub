-- Site section/feature visibility settings, editable from admin Settings.
create table if not exists public.site_settings (
  key text primary key,
  value text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
drop policy if exists "site settings public read" on public.site_settings;
create policy "site settings public read" on public.site_settings
  for select to public using (true);
insert into public.site_settings (key, value) values
  ('show_hero','0'),('hero_title','পণ্য হাতে পেয়ে টাকা'),('hero_subtitle','কার্ড লাগবে না — শুধু নাম, মোবাইল আর ঠিকানা।'),
  ('show_featured','1'),('featured_title','ফিচার্ড'),('show_products','1'),('products_title','সব পণ্য'),
  ('show_group_filter','1'),('show_footer','1'),
  ('show_benefits','1'),('show_how_order','1'),('show_faq','1'),('show_cta','1'),('coupons_enabled','1'),('registration_enabled','1'),('withdrawals_enabled','1')
on conflict (key) do nothing;
