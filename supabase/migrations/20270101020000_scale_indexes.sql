-- Scale preparation: indexes for the public catalogue read path.
create index if not exists products_active_created_idx
  on public.products (is_active, created_at);
create index if not exists orders_phone_created_idx
  on public.orders (phone, created_at desc);
