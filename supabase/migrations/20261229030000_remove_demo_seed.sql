-- Remove demo seed data inserted by 20260922082043 (8 demo products, 2 demo coupons).
-- Idempotent: matches only the exact demo name+price / code+type+value pairs,
-- so real products or coupons are never touched. Safe to re-run (no-op once removed).
-- Products referenced by an order item are kept, so order history is never broken.

DELETE FROM public.products p
WHERE (p.name, p.price) IN (
  ('প্রিমিয়াম কটন টি-শার্ট', 650),
  ('স্মার্ট ফিটনেস ব্যান্ড', 1890),
  ('ওয়্যারলেস ইয়ারবাড', 1450),
  ('স্টেইনলেস স্টিল ওয়াটার বোতল', 780),
  ('অর্গানিক মধু (৫০০ গ্রাম)', 950),
  ('লেদার ওয়ালেট', 1150),
  ('LED ডেস্ক ল্যাম্প', 1320),
  ('স্কিন কেয়ার কম্বো', 1680)
)
AND NOT EXISTS (
  SELECT 1 FROM public.order_items oi WHERE oi.product_id = p.id
);

DELETE FROM public.coupons
WHERE (code, discount_type, value) IN (
  ('WELCOME10', 'percent', 10),
  ('SAVE100', 'fixed', 100)
)
AND COALESCE(used_count, 0) = 0;
