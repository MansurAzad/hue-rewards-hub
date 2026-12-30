-- Product image gallery: ordered list of image URLs per product.
-- image_url stays as the primary (first) image for cards/cart/orders.
alter table public.products
  add column if not exists image_urls text[] not null default '{}';

update public.products
set image_urls = array[image_url]
where coalesce(array_length(image_urls, 1), 0) = 0
  and coalesce(image_url, '') <> '';
