-- Product groups (2026-12-31, owner request): admin-managed groups so
-- products/packages can be organised, renamed and filtered flexibly.
-- Additive only: products.category (free text) stays and is kept in sync
-- with the group name by the server functions, so the storefront filter,
-- related products and old data keep working. Existing products are
-- backfilled into groups from their current category. Idempotent.

create table if not exists public.product_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 100),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists product_groups_name_lower_key
  on public.product_groups (lower(btrim(name)));

alter table public.products
  add column if not exists group_id uuid
  references public.product_groups(id) on delete set null;

create index if not exists products_group_id_idx
  on public.products (group_id);

-- Backfill: one group per existing category, then link the products.
insert into public.product_groups (name)
select distinct btrim(category)
from public.products
where btrim(coalesce(category, '')) <> ''
on conflict do nothing;

update public.products p
set group_id = g.id
from public.product_groups g
where p.group_id is null
  and btrim(coalesce(p.category, '')) <> ''
  and lower(btrim(p.category)) = lower(btrim(g.name));

-- RLS: shoppers may read active groups; a signed-in admin may read all
-- (so the panel loads with their own JWT). Writes go through server
-- functions with the service key only; no write policy is added.
alter table public.product_groups enable row level security;

drop policy if exists "public read active product groups" on public.product_groups;
create policy "public read active product groups"
  on public.product_groups for select to anon, authenticated
  using (is_active);

drop policy if exists "admin read product groups" on public.product_groups;
create policy "admin read product groups"
  on public.product_groups for select to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role));

revoke all on public.product_groups from anon, authenticated;
grant select on public.product_groups to anon, authenticated;
grant all on public.product_groups to service_role;
