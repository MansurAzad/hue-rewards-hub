import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { FALLBACK_SUPABASE_PUBLISHABLE_KEY, FALLBACK_SUPABASE_URL } from "@/integrations/supabase/public-config";

const PRODUCT_COLUMNS =
  "id, name, description, category, price, compare_at_price, image_url, image_urls, stock, is_featured, created_at";

function publicClient() {
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"] || FALLBACK_SUPABASE_PUBLISHABLE_KEY;
  return createClient<Database>(process.env["SUPABASE_URL"] || FALLBACK_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, {
          ...init,
          headers: h,
          // 15s default timeout; an explicit caller signal still wins via any().
          signal: init?.signal
            ? typeof AbortSignal.any === "function"
              ? AbortSignal.any([init.signal, AbortSignal.timeout(15_000)])
              : init.signal
            : AbortSignal.timeout(15_000),
        });
      },
    },
  });
}

// Short in-memory cache per server instance: during a traffic spike the
// public catalogue/settings are read from memory instead of hitting the
// database for every visitor. 30s staleness is fine for display data;
// orders always re-check stock/price atomically in the database.
const memo = new Map<string, { at: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
// Single-flight: concurrent cold requests share one database load instead
// of stampeding the database during a traffic spike.
async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const promise = load()
    .then((value) => {
      memo.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

type RatingMap = Record<string, { rating: number; count: number }>;

async function ratingsFor(productIds: string[]): Promise<RatingMap> {
  if (productIds.length === 0) return {};
  const { data } = await publicClient()
    .from("product_reviews")
    .select("product_id, rating")
    .in("product_id", productIds)
    .limit(2000);
  const acc: Record<string, { sum: number; count: number }> = {};
  for (const row of data ?? []) {
    const cur = acc[row.product_id] ?? { sum: 0, count: 0 };
    cur.sum += Number(row.rating);
    cur.count += 1;
    acc[row.product_id] = cur;
  }
  const out: RatingMap = {};
  for (const [id, v] of Object.entries(acc)) {
    out[id] = { rating: Math.round((v.sum / v.count) * 10) / 10, count: v.count };
  }
  return out;
}

export const listProducts = createServerFn({ method: "GET" }).handler(async () =>
  cached("products", 30_000, async () => {
  const { data, error } = await publicClient()
    .from("products")
    .select(PRODUCT_COLUMNS)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) throw new Error(error.message);
  const products = data ?? [];
  const ratings = await ratingsFor(products.map((p) => p.id));
    return products.map((p) => ({
      ...p,
      rating: ratings[p.id]?.rating ?? 0,
      review_count: ratings[p.id]?.count ?? 0,
    }));
  }),
);

export const getProduct = createServerFn({ method: "GET" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }) =>
    cached(`product:${data.id}`, 30_000, async () => {
    const client = publicClient();
    const { data: row, error } = await client
      .from("products")
      .select(PRODUCT_COLUMNS)
      .eq("id", data.id)
      .eq("is_active", true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return null;

    const [{ data: reviews }, { data: related }] = await Promise.all([
      client
        .from("product_reviews")
        .select("id, user_id, reviewer_name, rating, comment, created_at")
        .eq("product_id", data.id)
        .order("created_at", { ascending: false })
        .limit(50),
      client
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("is_active", true)
        .eq("category", row.category)
        .neq("id", row.id)
        .limit(4),
    ]);

    const list = reviews ?? [];
    const count = list.length;
    const rating = count === 0 ? 0 : Math.round((list.reduce((s, r) => s + Number(r.rating), 0) / count) * 10) / 10;

    return { ...row, rating, review_count: count, reviews: list, related: related ?? [] };
    }),
  );

// Public display defaults (owner's commission rule). Used only when the
// server cannot read commission_settings, for example when the hosting
// environment has no service-role key yet, so public pages still load.
// Actual payouts always read the database settings server-side.
const DEFAULT_PUBLIC_SETTINGS: Record<string, number> = {
  self_cashback: 0,
  level1_fixed: 100,
  level2_fixed: 80,
  level3_fixed: 50,
  level4_fixed: 20,
  level5_fixed: 20,
  level6_fixed: 20,
  level7_fixed: 20,
  level8_fixed: 30,
  max_levels: 8,
  commission_every_order: 1,
  delivery_charge_dhaka: 60,
  delivery_charge_outside: 120,
  free_delivery_min: 0,
};

export const getPublicCommissionSettings = createServerFn({ method: "GET" }).handler(async () =>
  cached("commission-settings", 30_000, async () => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.from("commission_settings").select("key, value");
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) return { ...DEFAULT_PUBLIC_SETTINGS };
    return data.reduce(
      (acc, row) => {
        acc[row.key] = Number(row.value);
        return acc;
      },
      {} as Record<string, number>,
    );
  } catch (error) {
    console.error("[shop] commission settings fallback:", error);
    return { ...DEFAULT_PUBLIC_SETTINGS };
  }
  }),
);

// Referral-code check for the signup form, so a wrong code is caught
// before the account is created instead of silently losing the bonus.
// Returns known=false when the server cannot verify (for example the
// service key is not configured yet); the form then warns the user.
export const checkReferralCode = createServerFn({ method: "POST" })
  .inputValidator((data: { code: string }) => data)
  .handler(async ({ data }) => {
    const code = data.code.trim();
    if (!code) return { known: true, valid: false };
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: row, error } = await supabaseAdmin
        .from("profiles")
        .select("referral_code")
        .eq("referral_code", code)
        .maybeSingle();
      if (error) return { known: false, valid: false };
      return { known: true, valid: !!row };
    } catch {
      return { known: false, valid: false };
    }
  });

export const SITE_SETTING_DEFAULTS: Record<string, string> = {
  show_splash: "0",
  show_hero: "0",
  hero_title: "পণ্য হাতে পেয়ে টাকা",
  hero_subtitle: "কার্ড লাগবে না — শুধু নাম, মোবাইল আর ঠিকানা।",
  show_featured: "1",
  featured_title: "ফিচার্ড",
  show_products: "1",
  products_title: "সব পণ্য",
  show_group_filter: "1",
  show_footer: "1",
  show_benefits: "1",
  show_how_order: "1",
  show_faq: "1",
  show_cta: "1",
  coupons_enabled: "1",
  registration_enabled: "1",
  withdrawals_enabled: "1",
  default_theme: "light",
};

export const getSiteSettings = createServerFn({ method: "GET" }).handler(async () =>
  cached("site-settings", 30_000, async () => {
  try {
    const { data, error } = await publicClient().from("site_settings").select("key, value");
    if (error) throw new Error(error.message);
    const out = { ...SITE_SETTING_DEFAULTS };
    for (const row of data ?? []) if (row.key in out) out[row.key] = row.value;
    return out;
  } catch {
    return { ...SITE_SETTING_DEFAULTS };
  }
  }),
);
