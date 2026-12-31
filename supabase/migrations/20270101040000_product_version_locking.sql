-- Optimistic locking for products (reels audit 2027-01-01): two admins (or
-- an admin and a stock-changing order) editing the same product must not
-- silently overwrite each other. `version` increments on every UPDATE via
-- trigger — including the order RPC's stock decrement and cancel restore,
-- which is intended: a stale admin form then fails with "reload" instead
-- of resurrecting old stock/price. Idempotent: safe to run twice.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS version bigint NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION public.bump_product_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
begin
  -- Always derive from the stored row, never from the incoming value, so
  -- no caller can pin or rewind the version.
  new.version := old.version + 1;
  return new;
end;
$function$;

DROP TRIGGER IF EXISTS products_bump_version ON public.products;
CREATE TRIGGER products_bump_version
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.bump_product_version();
