import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeBdPhone } from "@/lib/format";

type CartLine = { id: string; quantity: number };

const SERVICE_KEY_MESSAGE =
  "এই কাজের জন্য সার্ভারের গোপন service key লাগবে, যা এখনো বসানো হয়নি। Vercel-এ cartiva-mart project → Settings → Environment Variables-এ SUPABASE_SERVICE_ROLE_KEY বসিয়ে Redeploy করুন, তারপর আবার চেষ্টা করুন। Key chat-এ বা code-এ দেবেন না।";

async function adminClient() {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    void supabaseAdmin.from;
    return supabaseAdmin;
  } catch {
    throw new Error(SERVICE_KEY_MESSAGE);
  }
}

// RPC errors from our money functions are already in Bangla; anything else
// (missing function before migration, network) gets a plain Bangla message.
function rpcError(error: { message: string } | null, fallback: string): Error {
  const msg = error?.message ?? "";
  if (/[\u0980-\u09FF]/.test(msg)) return new Error(msg);
  if (/function .* does not exist|schema cache/i.test(msg))
    return new Error("সার্ভারের নতুন ব্যবস্থা এখনো চালু হয়নি (migration চালাতে হবে)। কিছুক্ষণ পর আবার চেষ্টা করুন।");
  return new Error(fallback);
}

// Site feature toggles must hold on the server too, not only hide the UI
// (nine-risk audit 2027-01-01). Missing row = enabled (defaults).
async function featureEnabled(
  supabaseAdmin: Awaited<ReturnType<typeof adminClient>>,
  key: string,
): Promise<boolean> {
  const { data } = await supabaseAdmin
    .from("site_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  return data?.value !== "0";
}

/* ------------------------------- dashboard ------------------------------- */

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;

    const [
      { data: profile },
      { data: orders },
      { data: txs },
      { data: withdrawals },
      { data: roles },
      { data: settings },
      { count: unread },
      { count: wishlistCount },
      { data: statsTxs },
    ] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      supabase.from("orders").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
      supabase
        .from("wallet_transactions")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("withdrawals").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
      supabase.from("user_roles").select("role").eq("user_id", userId),
      supabase.from("commission_settings").select("*"),
      supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null),
      supabase.from("wishlists").select("id", { count: "exact", head: true }).eq("user_id", userId),
      // All money rows for totals: the 100-row history limit above must
      // not shrink referral earnings once a user has many transactions.
      supabase
        .from("wallet_transactions")
        .select("amount, kind, level")
        .eq("user_id", userId)
        .in("kind", ["referral", "reversal", "purchase_cashback"]),
    ]);
    const allTxs = statsTxs ?? [];

    // Team tree needs the service-role client. If the hosting env has no
    // service key yet, degrade to empty team data instead of failing the
    // whole dashboard (profile, orders, wallet and the admin link must
    // still work from the user's own RLS-scoped reads above).
    const levels: { level: number; members: number; active: number; earned: number }[] = [];
    let directs: { full_name: string; referral_code: string; is_active: boolean; created_at: string }[] = [];
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      let current: string[] = [userId];
      for (let lvl = 1; lvl <= 8; lvl++) {
        if (current.length === 0) {
          levels.push({ level: lvl, members: 0, active: 0, earned: 0 });
          continue;
        }
        const { data: kids } = await supabaseAdmin.from("profiles").select("id, is_active").in("referred_by", current);
        const rows = kids ?? [];
        const earned = allTxs.filter((t) => t.level === lvl).reduce((s, t) => s + Number(t.amount), 0);
        levels.push({
          level: lvl,
          members: rows.length,
          active: rows.filter((r) => r.is_active).length,
          earned,
        });
        current = rows.map((k) => k.id);
      }

      const { data: directRows } = await supabaseAdmin
        .from("profiles")
        .select("full_name, referral_code, is_active, created_at")
        .eq("referred_by", userId)
        .order("created_at", { ascending: false })
        .limit(50);
      directs = directRows ?? [];
    } catch (err) {
      console.error("[dashboard] team data unavailable:", err instanceof Error ? err.message : err);
      if (levels.length === 0) {
        for (let lvl = 1; lvl <= 8; lvl++) {
          const earned = allTxs.filter((t) => t.level === lvl).reduce((s, t) => s + Number(t.amount), 0);
          levels.push({ level: lvl, members: 0, active: 0, earned });
        }
      }
    }

    const settingsMapped = (settings ?? []).reduce(
      (acc, row) => {
        acc[row.key] = Number(row.value);
        return acc;
      },
      {} as Record<string, number>,
    );

    const orderList = orders ?? [];
    const txList = txs ?? [];
    const wdList = withdrawals ?? [];

    return {
      profile,
      orders: orderList,
      transactions: txList,
      withdrawals: wdList,
      levels,
      directs: directs ?? [],
      isAdmin: (roles ?? []).some((r) => r.role === "admin"),
      settings: settingsMapped,
      unreadNotifications: unread ?? 0,
      wishlistCount: wishlistCount ?? 0,
      stats: {
        spent: orderList.filter((o) => o.status === "delivered").reduce((s, o) => s + Number(o.total), 0),
        openOrders: orderList.filter((o) => o.status !== "delivered" && o.status !== "cancelled").length,
        referralEarned: allTxs.filter((t) => t.kind === "referral" || (t.kind === "reversal" && t.level != null)).reduce((s, t) => s + Number(t.amount), 0),
        cashback: allTxs.filter((t) => t.kind === "purchase_cashback" || (t.kind === "reversal" && t.level == null)).reduce((s, t) => s + Number(t.amount), 0),
        withdrawn: wdList.filter((w) => w.status === "approved").reduce((s, w) => s + Number(w.amount), 0),
        pendingWithdrawal: wdList.filter((w) => w.status === "pending").reduce((s, w) => s + Number(w.amount), 0),
      },
    };
  });

export const getOrderDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: order, error } = await supabase
      .from("orders")
      .select("*")
      .eq("id", data.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!order) throw new Error("অর্ডারটি পাওয়া যায়নি");

    const [{ data: items }, { data: history }] = await Promise.all([
      supabase.from("order_items").select("*").eq("order_id", order.id),
      supabase.from("order_status_history").select("*").eq("order_id", order.id).order("created_at", { ascending: true }),
    ]);

    return { order, items: items ?? [], history: history ?? [] };
  });

export const cancelOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; reason: string }) => ({
    id: data.id,
    reason: (data.reason ?? "").trim().slice(0, 300),
  }))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: order, error } = await supabase
      .from("orders")
      .select("id, status")
      .eq("id", data.id)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!order) throw new Error("অর্ডারটি পাওয়া যায়নি");

    const supabaseAdmin = await adminClient();

    // Already cancelled: run the exactly-once repair (stock/coupon/commission)
    // so a half-finished cancel can be retried safely.
    if (order.status === "cancelled") {
      const { error: recErr } = await supabaseAdmin.rpc("reconcile_cancelled_order" as never, {
        _order_id: order.id,
      } as never);
      if (recErr) throw rpcError(recErr, "বাতিলের মেরামত করা যায়নি, আবার চেষ্টা করুন");
      return { ok: true };
    }
    if (order.status !== "pending") throw new Error("শুধু পেন্ডিং অর্ডার বাতিল করা যায়");

    // Conditional update: only the winning cancel proceeds to repair.
    const { data: changed, error: cErr } = await supabaseAdmin
      .from("orders")
      .update({ status: "cancelled", cancel_reason: data.reason, updated_at: new Date().toISOString() })
      .eq("id", order.id)
      .eq("status", "pending")
      .select("id");
    if (cErr) throw new Error(cErr.message);
    if (!changed || changed.length === 0) throw new Error("শুধু পেন্ডিং অর্ডার বাতিল করা যায়");

    // Stock restore + coupon release, exactly once (retryable above).
    const { error: recErr } = await supabaseAdmin.rpc("reconcile_cancelled_order" as never, {
      _order_id: order.id,
    } as never);
    if (recErr) throw rpcError(recErr, "অর্ডার বাতিল হয়েছে, কিন্তু স্টক/কুপন ফেরত বাকি আছে — আবার বাতিল চাপুন");

    await supabaseAdmin.from("order_status_history").insert({
      order_id: order.id,
      status: "cancelled",
      note: data.reason || "ক্রেতা বাতিল করেছেন",
      changed_by: userId,
    });
    await supabaseAdmin.from("notifications").insert({
      user_id: userId,
      title: "অর্ডার বাতিল হয়েছে",
      body: `আপনার অর্ডারটি বাতিল করা হয়েছে।`,
      link: `/orders/${order.id}`,
    });

    return { ok: true };
  });

/* --------------------------------- orders -------------------------------- */

export const validateCoupon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { code: string; subtotal: number }) => ({
    code: (data.code ?? "").trim().toUpperCase().slice(0, 40),
    subtotal: Number(data.subtotal) || 0,
  }))
  .handler(async ({ data, context }) => {
    if (!data.code) throw new Error("কুপন কোড দিন");
    // Coupon codes are not readable by ordinary users anymore; validate
    // server-side with the privileged client and return only the discount.
    const supabaseAdmin = await adminClient();
    if (!(await featureEnabled(supabaseAdmin, "coupons_enabled")))
      throw new Error("কুপন ব্যবহার এখন বন্ধ আছে");
    const { data: coupon, error } = await supabaseAdmin
      .from("coupons")
      .select("*")
      .eq("code", data.code)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!coupon || !coupon.is_active) throw new Error("কুপনটি সঠিক নয়");
    if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) throw new Error("কুপনের মেয়াদ শেষ");
    if (coupon.max_uses > 0 && coupon.used_count >= coupon.max_uses) throw new Error("কুপনের ব্যবহারের সীমা শেষ");
    if (data.subtotal < Number(coupon.min_order))
      throw new Error(`এই কুপনে সর্বনিম্ন ৳${Number(coupon.min_order)} অর্ডার লাগবে`);

    const discount =
      coupon.discount_type === "percent"
        ? Math.round(((data.subtotal * Number(coupon.value)) / 100) * 100) / 100
        : Number(coupon.value);

    return {
      code: coupon.code,
      discount: Math.min(discount, data.subtotal),
      discount_type: coupon.discount_type,
      value: Number(coupon.value),
    };
  });

export const placeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      name: string;
      phone: string;
      address: string;
      items: CartLine[];
      note?: string;
      coupon?: string;
      insideDhaka?: boolean;
      saveAddress?: boolean;
      idempotencyKey?: string;
    }) => {
      const name = data.name.trim();
      const phone = normalizeBdPhone(data.phone);
      const address = data.address.trim();
      if (name.length < 2 || name.length > 100) throw new Error("নাম সঠিকভাবে লিখুন");
      if (!/^01[3-9]\d{8}$/.test(phone)) throw new Error("সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)");
      if (address.length < 8 || address.length > 500) throw new Error("সম্পূর্ণ ঠিকানা লিখুন");
      if (!Array.isArray(data.items) || data.items.length === 0) throw new Error("কার্ট খালি");
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      for (const line of data.items) {
        if (!uuidRe.test(line.id ?? "")) throw new Error("কার্টের পণ্য সঠিক নয়");
      }
      const idempotencyKey =
        data.idempotencyKey && uuidRe.test(data.idempotencyKey) ? data.idempotencyKey : null;
      return {
        name,
        phone,
        address,
        items: data.items.slice(0, 50),
        note: (data.note ?? "").trim().slice(0, 500),
        coupon: (data.coupon ?? "").trim().toUpperCase().slice(0, 40),
        insideDhaka: data.insideDhaka !== false,
        saveAddress: data.saveAddress === true,
        idempotencyKey,
      };
    },
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const supabaseAdmin = await adminClient();
    if (data.coupon && !(await featureEnabled(supabaseAdmin, "coupons_enabled")))
      throw new Error("কুপন ব্যবহার এখন বন্ধ আছে");

    // One DB transaction: order + items + stock + coupon, idempotent on the
    // client key — a double-click/retry returns the original order instead
    // of creating a duplicate or reserving stock twice.
    const { data: result, error } = await supabaseAdmin.rpc("place_order" as never, {
      _user_id: userId,
      _idempotency_key: data.idempotencyKey,
      _name: data.name,
      _phone: data.phone,
      _address: data.address,
      _note: data.note,
      _inside_dhaka: data.insideDhaka,
      _coupon_code: data.coupon,
      _items: data.items.map((i) => ({ id: i.id, quantity: Math.floor(Number(i.quantity)) })),
    } as never);
    if (error) throw rpcError(error, "অর্ডার করা যায়নি, আবার চেষ্টা করুন");

    const r = result as unknown as {
      order_id: string;
      total: number;
      subtotal: number;
      delivery: number;
      discount: number;
      duplicate: boolean;
    };

    if (data.saveAddress && !r.duplicate) {
      await supabase.from("addresses").insert({
        user_id: userId,
        label: "ডেলিভারি",
        full_name: data.name,
        phone: data.phone,
        address: data.address,
        is_inside_dhaka: data.insideDhaka,
      });
    }

    return {
      orderId: r.order_id,
      total: Number(r.total),
      subtotal: Number(r.subtotal),
      delivery: Number(r.delivery),
      discount: Number(r.discount),
      duplicate: r.duplicate === true,
    };
  });

/* ------------------------------- withdrawals ------------------------------ */

export const requestWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { amount: number; method: string; account_number: string }) => {
    // Round to paisa so float dust (e.g. 100.005) can never create a
    // fractional-taka withdrawal the wallet math does not expect.
    const amount = Math.round(Number(data.amount) * 100) / 100;
    const account = data.account_number.trim();
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) throw new Error("সঠিক পরিমাণ দিন");
    if (!["bkash", "nagad", "rocket"].includes(data.method)) throw new Error("পেমেন্ট মাধ্যম নির্বাচন করুন");
    if (!/^01[3-9]\d{8}$/.test(account)) throw new Error("সঠিক অ্যাকাউন্ট নম্বর দিন");
    return { amount, method: data.method, account_number: account };
  })
  .handler(async ({ data, context }) => {
    // Atomic in the DB: profile row lock + active/minimum/balance-minus-
    // pending checks + duplicate guard + insert, in one transaction.
    const supabaseAdmin = await adminClient();
    if (!(await featureEnabled(supabaseAdmin, "withdrawals_enabled")))
      throw new Error("টাকা উত্তোলনের অনুরোধ এখন বন্ধ আছে");
    const { error } = await supabaseAdmin.rpc("request_withdrawal" as never, {
      _user_id: context.userId,
      _amount: data.amount,
      _method: data.method,
      _account_number: data.account_number,
    } as never);
    if (error) throw rpcError(error, "উত্তোলন রিকোয়েস্ট করা যায়নি, আবার চেষ্টা করুন");
    return { ok: true };
  });

/* -------------------------------- profile -------------------------------- */

export const updateProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { full_name: string; phone: string; avatar_url?: string }) => {
    const full_name = data.full_name.trim();
    const phone = normalizeBdPhone(data.phone.trim());
    if (full_name.length < 2 || full_name.length > 100) throw new Error("নাম সঠিকভাবে লিখুন");
    if (phone && !/^01[3-9]\d{8}$/.test(phone)) throw new Error("সঠিক মোবাইল নম্বর দিন");
    const avatar_url = (data.avatar_url ?? "").trim();
    if (avatar_url.length > 1000) throw new Error("ছবির লিংক অনেক বড়");
    if (avatar_url && !(avatar_url.startsWith("/") && !avatar_url.startsWith("//"))) {
      let ok = false;
      try {
        ok = new URL(avatar_url).protocol === "https:";
      } catch {
        ok = false;
      }
      if (!ok) throw new Error("ছবির লিংক https:// দিয়ে শুরু হতে হবে");
    }
    return { full_name, phone, avatar_url };
  })
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("profiles").update(data).eq("id", context.userId);
    if (error) {
      if (/profiles_phone_unique|duplicate key/i.test(error.message))
        throw new Error("এই মোবাইল নম্বর দিয়ে আগেই একটি অ্যাকাউন্ট আছে। অন্য নম্বর দিন।");
      throw new Error(error.message);
    }
    return { ok: true };
  });

/* -------------------------------- addresses ------------------------------- */

export const listAddresses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("addresses")
      .select("*")
      .eq("user_id", context.userId)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const saveAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      id?: string;
      label: string;
      full_name: string;
      phone: string;
      address: string;
      city?: string;
      is_inside_dhaka: boolean;
      is_default: boolean;
    }) => {
      const label = (data.label ?? "").trim();
      const full_name = data.full_name.trim();
      const phone = data.phone.trim();
      const address = data.address.trim();
      const city = (data.city ?? "").trim();
      if (label.length > 50) throw new Error("ঠিকানার নাম সর্বোচ্চ ৫০ অক্ষর হতে পারবে");
      if (full_name.length < 2 || full_name.length > 100) throw new Error("নাম সঠিকভাবে লিখুন");
      if (!/^01[3-9]\d{8}$/.test(phone)) throw new Error("সঠিক মোবাইল নম্বর দিন");
      if (address.length < 8 || address.length > 500) throw new Error("সম্পূর্ণ ঠিকানা লিখুন (সর্বোচ্চ ৫০০ অক্ষর)");
      if (city.length > 100) throw new Error("শহরের নাম সর্বোচ্চ ১০০ অক্ষর হতে পারবে");
      return { ...data, label, full_name, phone, address, city };
    },
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const row = {
      user_id: userId,
      label: data.label.trim() || "বাসা",
      full_name: data.full_name.trim(),
      phone: data.phone.trim(),
      address: data.address.trim(),
      city: (data.city ?? "").trim(),
      is_inside_dhaka: data.is_inside_dhaka,
      is_default: data.is_default,
      updated_at: new Date().toISOString(),
    };
    if (data.is_default) {
      await supabase.from("addresses").update({ is_default: false }).eq("user_id", userId);
    }
    const { error } = data.id
      ? await supabase.from("addresses").update(row).eq("id", data.id).eq("user_id", userId)
      : await supabase.from("addresses").insert(row);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("addresses")
      .delete()
      .eq("id", data.id)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* ------------------------------ notifications ----------------------------- */

export const getNotifications = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("notifications")
      .select("*")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const markNotificationsRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id?: string }) => data ?? {})
  .handler(async ({ data, context }) => {
    let q = context.supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", context.userId)
      .is("read_at", null);
    if (data.id) q = q.eq("id", data.id);
    const { error } = await q;
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* -------------------------------- wishlist ------------------------------- */

export const getWishlist = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("wishlists")
      .select("id, created_at, product:products(id, name, price, compare_at_price, image_url, category, stock)")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const toggleWishlist = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { productId: string }) => data)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: existing } = await supabase
      .from("wishlists")
      .select("id")
      .eq("user_id", userId)
      .eq("product_id", data.productId)
      .maybeSingle();
    if (existing) {
      await supabase.from("wishlists").delete().eq("id", existing.id);
      return { saved: false };
    }
    const { error } = await supabase.from("wishlists").insert({ user_id: userId, product_id: data.productId });
    if (error) throw new Error(error.message);
    return { saved: true };
  });

export const isWishlisted = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { productId: string }) => data)
  .handler(async ({ data, context }) => {
    const { count } = await context.supabase
      .from("wishlists")
      .select("id", { count: "exact", head: true })
      .eq("user_id", context.userId)
      .eq("product_id", data.productId);
    return { saved: (count ?? 0) > 0 };
  });

/* --------------------------------- reviews ------------------------------- */

export const submitReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { productId: string; rating: number; comment: string }) => {
    const rating = Math.round(Number(data.rating));
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) throw new Error("১ থেকে ৫ স্টার দিন");
    return { productId: data.productId, rating, comment: (data.comment ?? "").trim().slice(0, 1000) };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { count } = await supabase
      .from("order_items")
      .select("id, orders!inner(user_id, status)", { count: "exact", head: true })
      .eq("product_id", data.productId)
      .eq("orders.user_id", userId)
      .eq("orders.status", "delivered");
    if ((count ?? 0) === 0) throw new Error("পণ্যটি ডেলিভারি পাওয়ার পর রিভিউ দিতে পারবেন");

    const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle();

    // Direct client INSERT/UPDATE on reviews is revoked (fake reviews);
    // write server-side only after the delivered-order check above.
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("product_reviews").upsert(
      {
        product_id: data.productId,
        user_id: userId,
        reviewer_name: profile?.full_name || "ক্রেতা",
        rating: data.rating,
        comment: data.comment,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "product_id,user_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { productId: string }) => data)
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("product_reviews")
      .delete()
      .eq("product_id", data.productId)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
