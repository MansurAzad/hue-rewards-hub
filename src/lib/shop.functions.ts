import { createServerFn } from "@tanstack/react-start";
import { normalizeBdPhone } from "@/lib/format";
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
    const code = data.code.trim().toUpperCase();
    if (!code) return { known: true, valid: false, referrerName: "" };
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: row, error } = await supabaseAdmin
        .from("profiles")
        .select("referral_code, full_name")
        .eq("referral_code", code)
        .maybeSingle();
      if (error) return { known: false, valid: false, referrerName: "" };
      return { known: true, valid: !!row, referrerName: row ? String(row.full_name ?? "").trim().split(/\s+/)[0] ?? "" : "" };
    } catch {
      return { known: false, valid: false, referrerName: "" };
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
    // Fail safe: registration is ON unless the admin explicitly set "0".
    // A missing/blank/garbled value must never lock new customers out
    // (2027-01-01 bug report: signup showed "registration closed").
    if (out["registration_enabled"] !== "0") out["registration_enabled"] = "1";
    return out;
  } catch {
    return { ...SITE_SETTING_DEFAULTS };
  }
  }),
);

// Username: unique login name (owner decision 2027-01-01).
export const checkUsername = createServerFn({ method: "POST" })
  .inputValidator((data: { username: string }) => data)
  .handler(async ({ data }) => {
    const username = (data.username ?? "").trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return { known: true, valid: false, taken: false };
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: row, error } = await supabaseAdmin.from("profiles").select("id").ilike("username", username).maybeSingle();
      if (error) return { known: false, valid: true, taken: false };
      return { known: true, valid: true, taken: !!row };
    } catch { return { known: false, valid: true, taken: false }; }
  });

// Login with username instead of email: resolve to the account email.
export const resolveLoginEmail = createServerFn({ method: "POST" })
  .inputValidator((data: { login: string }) => data)
  .handler(async ({ data }) => {
    const login = (data.login ?? "").trim().toLowerCase();
    if (login.includes("@")) return { email: login };
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: row } = await supabaseAdmin.from("profiles").select("email").ilike("username", login).maybeSingle();
      return { email: row?.email ?? "" };
    } catch { return { email: "" }; }
  });

// --- Easy signup captcha (no email verification) ---------------------------
// Owner decision 2027-01-01: buying users must not wait for an email
// verification link. Instead the signup form shows a tiny sum (for example
// ৩ + ৪ = ?) that ordinary people can answer on a phone. The challenge is
// issued and checked on the server: the token is HMAC-signed with a
// server-only secret, expires in 5 minutes, and each challenge can be tried
// only once, so a bot cannot guess repeatedly or forge a challenge. The
// account is then created server-side already email-confirmed, and the
// browser signs in immediately. Direct Supabase signup is disabled in the
// project auth config, so this captcha path is the only way in.
const usedCaptchaNonces = new Map<string, number>();

async function captchaCrypto() {
  const secret = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!secret) throw new Error("অ্যাকাউন্ট খোলা এখন সম্ভব হচ্ছে না, একটু পরে আবার চেষ্টা করুন");
  const crypto = await import("node:crypto");
  const sign = (payload: string) =>
    crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return { crypto, sign };
}

export const getCaptchaChallenge = createServerFn({ method: "GET" }).handler(async () => {
  const { crypto, sign } = await captchaCrypto();
  const a = 2 + crypto.randomInt(8); // 2..9
  const b = 2 + crypto.randomInt(8); // 2..9
  const payload = Buffer.from(
    JSON.stringify({ a, b, exp: Date.now() + 5 * 60_000, nonce: crypto.randomUUID() }),
  ).toString("base64url");
  return { a, b, token: `${payload}.${sign(payload)}` };
});

export const signUpWithCaptcha = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      username: string;
      fullName: string;
      email: string;
      password: string;
      phone: string;
      referralCode?: string;
      captchaToken: string;
      captchaAnswer: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const username = (data.username ?? "").trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(username))
      throw new Error("Username শুধু ছোট হাতের ইংরেজি অক্ষর, সংখ্যা ও _ দিয়ে ৩–২০ অক্ষরের হবে");
    const fullName = (data.fullName ?? "").trim().slice(0, 100);
    if (fullName.length < 2) throw new Error("পুরো নাম লিখুন");
    const email = (data.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
      throw new Error("সঠিক ইমেইল ঠিকানা দিন");
    const password = data.password ?? "";
    if (password.length < 8) throw new Error("পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে");
    const phone = normalizeBdPhone(data.phone ?? "");
    if (!/^01[3-9]\d{8}$/.test(phone)) throw new Error("সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX)");
    const referralCode = (data.referralCode ?? "").trim().toUpperCase().slice(0, 50);
    // Registration toggle must hold on the server too, not just hide a button.
    {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: reg } = await supabaseAdmin
        .from("site_settings").select("value").eq("key", "registration_enabled").maybeSingle();
      if (reg?.value === "0") throw new Error("নতুন রেজিস্ট্রেশন এখন বন্ধ আছে");
    }

    // Verify the captcha on the server. Bengali digits are accepted too.
    const { crypto, sign } = await captchaCrypto();
    const [payload, signature] = (data.captchaToken ?? "").split(".");
    let challenge: { a: number; b: number; exp: number; nonce: string } | null = null;
    if (payload && signature) {
      const expected = sign(payload);
      const given = Buffer.from(signature);
      const want = Buffer.from(expected);
      if (given.length === want.length && crypto.timingSafeEqual(given, want)) {
        try {
          challenge = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        } catch {
          challenge = null;
        }
      }
    }
    const now = Date.now();
    for (const [nonce, exp] of usedCaptchaNonces) if (exp < now) usedCaptchaNonces.delete(nonce);
    if (!challenge || challenge.exp < now || usedCaptchaNonces.has(challenge.nonce)) {
      throw new Error("যাচাইয়ের প্রশ্নটির সময় শেষ। নতুন প্রশ্ন নিয়ে আবার উত্তর দিন।");
    }
    // One try per challenge, right or wrong, so bots cannot keep guessing.
    usedCaptchaNonces.set(challenge.nonce, challenge.exp);
    const answerText = (data.captchaAnswer ?? "").replace(/[০-৯]/g, (d) =>
      String("০১২৩৪৫৬৭৮৯".indexOf(d)),
    );
    if (Number(answerText.trim()) !== challenge.a + challenge.b) {
      throw new Error("যোগফলটি ঠিক হয়নি। নতুন প্রশ্নের উত্তর দিন।");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Respect the admin registration on/off switch on the server too.
    const { data: regRow } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "registration_enabled")
      .maybeSingle();
    if (regRow?.value === "0") throw new Error("নতুন অ্যাকাউন্ট খোলা এখন বন্ধ আছে");

    if (referralCode) {
      const { data: ref } = await supabaseAdmin
        .from("profiles")
        .select("referral_code, email")
        .ilike("referral_code", referralCode)
        .maybeSingle();
      if (!ref)
        throw new Error(
          "রেফারেল কোডটি সঠিক নয়। কোডটি ঠিক করুন, অথবা কোড ছাড়া অ্যাকাউন্ট খুলতে ঘরটি খালি রাখুন।",
        );
      if (ref.email.toLowerCase() === email) throw new Error("নিজেকে নিজের রেফারার করা যাবে না");
    }

    const { data: existing } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle();
    if (existing) throw new Error("এই ইমেইল দিয়ে আগেই একটি অ্যাকাউন্ট আছে। লগইন করুন।");

    // One mobile number = one account (owner decision 2027-01-01), so the
    // same person cannot open many accounts and pay commission to
    // themselves. The DB unique index is the backstop; this gives Bangla.
    const { data: usernameTaken } = await supabaseAdmin
      .from("profiles").select("id").ilike("username", username).maybeSingle();
    if (usernameTaken)
      throw new Error("এই Username আগেই নেওয়া হয়েছে। অন্য একটি Username দিন।");
    const { data: phoneTaken } = await supabaseAdmin
      .from("profiles").select("id").eq("phone", phone).maybeSingle();
    if (phoneTaken)
      throw new Error("এই মোবাইল নম্বর দিয়ে আগেই একটি অ্যাকাউন্ট আছে। সেই অ্যাকাউন্টে লগইন করুন।");

    // Created already confirmed: no verification email, no waiting.
    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        username,
        full_name: fullName,
        phone,
        ...(referralCode ? { referral_code: referralCode } : {}),
      },
    });
    if (createError || !created?.user) {
      const msg = createError?.message ?? "";
      if (/already|exists|registered/i.test(msg))
        throw new Error("এই ইমেইল দিয়ে আগেই একটি অ্যাকাউন্ট আছে। লগইন করুন।");
      if (/password/i.test(msg)) throw new Error("পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে");
      throw new Error("অ্যাকাউন্ট খোলা যায়নি, আবার চেষ্টা করুন");
    }
    return { ok: true };
  });
