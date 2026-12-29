import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

async function assertAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// Reads in the admin panel run with the admin's own JWT under RLS
// (admin-read policies, migration 20261229040000), so every section loads
// even when the hosting env has no service key. Writes and money moves
// still need the service-role client; when the key is missing, say so in
// plain Bangla instead of leaving the panel on "loading" or showing a raw
// English env error.
const SERVICE_KEY_MESSAGE =
  "এই কাজের জন্য সার্ভারের গোপন service key লাগবে, যা এখনো বসানো হয়নি। Vercel-এ cartiva-mart project → Settings → Environment Variables-এ SUPABASE_SERVICE_ROLE_KEY বসিয়ে Redeploy করুন, তারপর আবার চেষ্টা করুন। Key chat-এ বা code-এ দেবেন না।";

async function adminClient() {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // The proxy creates the client on first property access; touch it here
    // so a missing key throws inside this try, not later in the handler.
    void supabaseAdmin.from;
    return supabaseAdmin;
  } catch {
    throw new Error(SERVICE_KEY_MESSAGE);
  }
}

// Optimistic-lock stock change: only succeeds if stock is still the value we
// read, so concurrent orders/cancels cannot oversell or double-restore.
async function changeStock(
  supabaseAdmin: SupabaseClient<Database>,
  productId: string,
  delta: number,
): Promise<boolean> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: p } = await supabaseAdmin.from("products").select("stock").eq("id", productId).maybeSingle();
    if (!p) return false;
    const next = p.stock + delta;
    if (next < 0) return false;
    const { data: updated } = await supabaseAdmin
      .from("products")
      .update({ stock: next })
      .eq("id", productId)
      .eq("stock", p.stock)
      .select("id");
    if (updated && updated.length > 0) return true;
  }
  return false;
}

// Legal order status moves. Cancelled is terminal; delivered can only be
// cancelled (return), which reverses commissions and restores stock.
const STATUS_TRANSITIONS: Record<string, string[]> = {
  pending: ["confirmed", "shipped", "delivered", "cancelled"],
  confirmed: ["shipped", "delivered", "cancelled"],
  shipped: ["delivered", "cancelled"],
  delivered: ["cancelled"],
  cancelled: [],
};

const SETTING_KEYS = [
  "self_cashback",
  "level1_percent",
  "level1_fixed",
  "level2_fixed",
  "level3_fixed",
  "level4_fixed",
  "level5_fixed",
  "level6_fixed",
  "level7_fixed",
  "level8_fixed",
  "max_levels",
  "commission_every_order",
  "withdrawal_min",
  "delivery_charge_dhaka",
  "delivery_charge_outside",
  "free_delivery_min",
];

export const getCommissionSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { data, error } = await context.supabase.from("commission_settings").select("*").in("key", SETTING_KEYS);
    if (error) throw new Error(error.message);
    return (data ?? []).reduce(
      (acc, row) => {
        acc[row.key] = Number(row.value);
        return acc;
      },
      {} as Record<string, number>,
    );
  });

export const updateCommissionSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const key of SETTING_KEYS) {
      if (!(key in data)) continue;
      const v = Number(data[key]);
      if (!Number.isFinite(v)) throw new Error(`সেটিংসের জন্য সঠিক সংখ্যা দিন: ${key}`);
      if (v < 0) throw new Error(`${key} ঋণাত্মক হতে পারবে না`);
      out[key] = v;
    }
    if (out["level1_percent"] !== undefined && out["level1_percent"] > 100)
      throw new Error("লেভেল ১ শতকরা ০-১০০ এর মধ্যে হতে হবে");
    if (out["max_levels"] !== undefined && (out["max_levels"] < 1 || out["max_levels"] > 8))
      throw new Error("সর্বোচ্চ ৮ লেভেল পর্যন্ত সমর্থিত");
    return out;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const now = new Date().toISOString();
    const rows = Object.entries(data).map(([key, value]) => ({ key, value, updated_at: now }));
    const { error } = await context.supabase.from("commission_settings").upsert(rows);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getAdminData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabase = context.supabase;

    const results = await Promise.all([
      supabase.from("products").select("*").order("created_at", { ascending: false }),
      supabase.from("orders").select("*").order("created_at", { ascending: false }).limit(500),
      supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(1000),
      supabase.from("withdrawals").select("*").order("created_at", { ascending: false }).limit(500),
      supabase.from("wallet_transactions").select("*").order("created_at", { ascending: false }).limit(1000),
      supabase.from("coupons").select("*").order("created_at", { ascending: false }),
      supabase.from("order_items").select("*").limit(3000),
      supabase
        .from("product_reviews")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200),
      supabase.from("user_roles").select("user_id, role"),
    ]);
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error("অ্যাডমিন ডেটা লোড করা যায়নি: " + failed.error.message);
    const [
      { data: products },
      { data: orders },
      { data: profiles },
      { data: withdrawals },
      { data: txs },
      { data: coupons },
      { data: items },
      { data: reviews },
      { data: roles },
    ] = results;

    const orderList = orders ?? [];
    const itemList = items ?? [];
    const delivered = orderList.filter((o) => o.status === "delivered");
    const revenue = delivered.reduce((s, o) => s + Number(o.total), 0);

    // sales by day (last 30 days)
    const byDay = new Map<string, { date: string; orders: number; revenue: number }>();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      byDay.set(d, { date: d, orders: 0, revenue: 0 });
    }
    for (const o of orderList) {
      const d = o.created_at.slice(0, 10);
      const row = byDay.get(d);
      if (!row) continue;
      row.orders += 1;
      if (o.status === "delivered") row.revenue += Number(o.total);
    }

    // top products
    const productTotals = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const it of itemList) {
      const cur = productTotals.get(it.product_name) ?? { name: it.product_name, quantity: 0, revenue: 0 };
      cur.quantity += it.quantity;
      cur.revenue += Number(it.unit_price) * it.quantity;
      productTotals.set(it.product_name, cur);
    }
    const topProducts = [...productTotals.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 8);

    const adminIds = new Set((roles ?? []).filter((r) => r.role === "admin").map((r) => r.user_id));
    const txList = txs ?? [];
    const wdList = withdrawals ?? [];
    const productList = products ?? [];

    return {
      products: productList,
      orders: orderList,
      orderItems: itemList,
      users: (profiles ?? []).map((p) => ({ ...p, is_admin: adminIds.has(p.id) })),
      withdrawals: wdList,
      transactions: txList,
      coupons: coupons ?? [],
      reviews: reviews ?? [],
      reports: { byDay: [...byDay.values()], topProducts },
      stats: {
        revenue,
        aov: delivered.length ? Math.round(revenue / delivered.length) : 0,
        totalOrders: orderList.length,
        openOrders: orderList.filter((o) => o.status === "pending" || o.status === "confirmed" || o.status === "shipped")
          .length,
        cancelledOrders: orderList.filter((o) => o.status === "cancelled").length,
        deliveredOrders: delivered.length,
        totalUsers: (profiles ?? []).length,
        activeUsers: (profiles ?? []).filter((p) => p.is_active).length,
        walletLiability: (profiles ?? []).reduce((s, p) => s + Number(p.wallet_balance), 0),
        commissionPaid: txList.filter((t) => t.kind === "referral").reduce((s, t) => s + Number(t.amount), 0),
        cashbackPaid: txList.filter((t) => t.kind === "purchase_cashback").reduce((s, t) => s + Number(t.amount), 0),
        withdrawnTotal: wdList.filter((w) => w.status === "approved").reduce((s, w) => s + Number(w.amount), 0),
        pendingWithdrawals: wdList.filter((w) => w.status === "pending").length,
        pendingWithdrawalAmount: wdList
          .filter((w) => w.status === "pending")
          .reduce((s, w) => s + Number(w.amount), 0),
        lowStock: productList.filter((p) => p.is_active && p.stock <= 5).length,
        outOfStock: productList.filter((p) => p.is_active && p.stock === 0).length,
        activeProducts: productList.filter((p) => p.is_active).length,
      },
    };
  });

export const getAdminOrderDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabase = context.supabase;
    const results = await Promise.all([
      supabase.from("orders").select("*").eq("id", data.id).maybeSingle(),
      supabase.from("order_items").select("*").eq("order_id", data.id),
      supabase
        .from("order_status_history")
        .select("*")
        .eq("order_id", data.id)
        .order("created_at", { ascending: true }),
    ]);
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error("অর্ডারের বিস্তারিত লোড করা যায়নি: " + failed.error.message);
    const [{ data: order }, { data: items }, { data: history }] = results;
    if (!order) throw new Error("অর্ডার পাওয়া যায়নি");
    return { order, items: items ?? [], history: history ?? [] };
  });

export const updateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { orderId: string; status: string; note?: string }) => {
    if (!["pending", "confirmed", "shipped", "delivered", "cancelled"].includes(data.status))
      throw new Error("Invalid status");
    return { orderId: data.orderId, status: data.status, note: (data.note ?? "").trim().slice(0, 300) };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();

    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id, user_id, status, total")
      .eq("id", data.orderId)
      .maybeSingle();
    if (!order) throw new Error("অর্ডার পাওয়া যায়নি");
    if (order.status === data.status) {
      // Retry path: re-running "delivered" re-attempts commission payout
      // (the DB function is idempotent and delivered-only).
      if (data.status === "delivered") {
        const { error: rpcErr } = await supabaseAdmin.rpc("distribute_commissions", { _order_id: data.orderId });
        if (rpcErr) throw new Error(rpcErr.message);
      }
      return { ok: true };
    }
    if (!(STATUS_TRANSITIONS[order.status] ?? []).includes(data.status))
      throw new Error(`এই স্ট্যাটাস পরিবর্তন করা যাবে না (${order.status} → ${data.status})`);

    // Conditional update: only the admin who wins the status race proceeds.
    const { data: changed, error } = await supabaseAdmin
      .from("orders")
      .update({
        status: data.status,
        updated_at: new Date().toISOString(),
        ...(data.status === "cancelled" ? { cancel_reason: data.note || "অ্যাডমিন বাতিল করেছেন" } : {}),
      })
      .eq("id", data.orderId)
      .eq("status", order.status)
      .select("id");
    if (error) throw new Error(error.message);
    if (!changed || changed.length === 0) throw new Error("অর্ডারের স্ট্যাটাস এরই মধ্যে বদলে গেছে, আবার দেখুন");

    if (data.status === "cancelled") {
      // Delivered -> cancelled is a return: reverse every commission first.
      // If reversal is unavailable (migration not run yet), put the status
      // back and refuse, rather than letting the money leak.
      if (order.status === "delivered") {
        const { error: revErr } = await supabaseAdmin.rpc("reverse_commissions" as never, {
          _order_id: data.orderId,
        } as never);
        if (revErr) {
          await supabaseAdmin.from("orders").update({ status: "delivered" }).eq("id", data.orderId);
          throw new Error("কমিশন ফেরতের ব্যবস্থা এখনো চালু হয়নি (migration চালাতে হবে): " + revErr.message);
        }
      }
      // Restore stock exactly once (only the winning transition reaches here).
      const { data: items } = await supabaseAdmin
        .from("order_items")
        .select("product_id, quantity")
        .eq("order_id", order.id);
      for (const it of items ?? []) {
        if (!it.product_id) continue;
        await changeStock(supabaseAdmin, it.product_id, it.quantity);
      }
    }

    await supabaseAdmin.from("order_status_history").insert({
      order_id: order.id,
      status: data.status,
      note: data.note,
      changed_by: context.userId,
    });

    const STATUS_BN: Record<string, string> = {
      pending: "পেন্ডিং",
      confirmed: "কনফার্ম হয়েছে",
      shipped: "পাঠানো হয়েছে",
      delivered: "ডেলিভারি সম্পন্ন",
      cancelled: "বাতিল হয়েছে",
    };
    await supabaseAdmin.from("notifications").insert({
      user_id: order.user_id,
      title: `অর্ডার ${STATUS_BN[data.status] ?? data.status}`,
      body: data.note || `আপনার ৳${Number(order.total)} টাকার অর্ডারের স্ট্যাটাস: ${STATUS_BN[data.status]}`,
      link: `/orders/${order.id}`,
    });

    if (data.status === "delivered") {
      const { error: rpcErr } = await supabaseAdmin.rpc("distribute_commissions", { _order_id: data.orderId });
      if (rpcErr) throw new Error(rpcErr.message);
    }
    return { ok: true };
  });

export const saveProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      id?: string;
      name: string;
      description: string;
      category: string;
      price: number;
      compare_at_price: number | null;
      image_url: string;
      stock: number;
      is_active: boolean;
      is_featured: boolean;
    }) => {
      if (!data.name.trim()) throw new Error("পণ্যের নাম দিন");
      if (!Number.isFinite(Number(data.price)) || Number(data.price) <= 0) throw new Error("সঠিক দাম দিন");
      return data;
    },
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const row = {
      name: data.name.trim(),
      description: data.description.trim(),
      category: data.category.trim(),
      price: Number(data.price),
      compare_at_price: data.compare_at_price ? Number(data.compare_at_price) : null,
      image_url: data.image_url.trim(),
      stock: Math.max(0, Math.floor(Number(data.stock) || 0)),
      is_active: data.is_active,
      is_featured: data.is_featured,
      updated_at: new Date().toISOString(),
    };
    const { error } = data.id
      ? await supabaseAdmin.from("products").update(row).eq("id", data.id)
      : await supabaseAdmin.from("products").insert(row);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("products").update({ is_active: false }).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adjustStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; stock: number }) => {
    const stock = Math.max(0, Math.floor(Number(data.stock)));
    if (!Number.isFinite(stock)) throw new Error("সঠিক স্টক সংখ্যা দিন");
    return { id: data.id, stock };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("products").update({ stock: data.stock }).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveCoupon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      id?: string;
      code: string;
      discount_type: string;
      value: number;
      min_order: number;
      max_uses: number;
      expires_at: string | null;
      is_active: boolean;
    }) => {
      const code = data.code.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{3,40}$/.test(code)) throw new Error("কুপন কোডে ৩-৪০টি ইংরেজি অক্ষর/সংখ্যা ব্যবহার করুন");
      if (!["percent", "fixed"].includes(data.discount_type)) throw new Error("ছাড়ের ধরন নির্বাচন করুন");
      const value = Number(data.value);
      if (!Number.isFinite(value) || value <= 0) throw new Error("সঠিক ছাড়ের পরিমাণ দিন");
      if (data.discount_type === "percent" && value > 100) throw new Error("শতকরা ছাড় ১০০ এর বেশি হতে পারবে না");
      return {
        ...data,
        code,
        value,
        min_order: Math.max(0, Number(data.min_order) || 0),
        max_uses: Math.max(0, Math.floor(Number(data.max_uses) || 0)),
      };
    },
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const row = {
      code: data.code,
      discount_type: data.discount_type,
      value: data.value,
      min_order: data.min_order,
      max_uses: data.max_uses,
      expires_at: data.expires_at ? new Date(data.expires_at).toISOString() : null,
      is_active: data.is_active,
      updated_at: new Date().toISOString(),
    };
    const { error } = data.id
      ? await supabaseAdmin.from("coupons").update(row).eq("id", data.id)
      : await supabaseAdmin.from("coupons").insert(row);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteCoupon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("coupons").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const processWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; approve: boolean; note?: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();

    const { data: wd, error } = await supabaseAdmin.from("withdrawals").select("*").eq("id", data.id).single();
    if (error) throw new Error(error.message);
    if (wd.status !== "pending") throw new Error("এই রিকোয়েস্টটি আগেই প্রসেস হয়েছে");

    if (data.approve) {
      const { data: profile } = await supabaseAdmin
        .from("profiles")
        .select("wallet_balance")
        .eq("id", wd.user_id)
        .single();
      const balance = Number(profile?.wallet_balance ?? 0);
      if (balance < Number(wd.amount)) throw new Error("ইউজারের পর্যাপ্ত ব্যালেন্স নেই");

      await supabaseAdmin
        .from("profiles")
        .update({ wallet_balance: balance - Number(wd.amount) })
        .eq("id", wd.user_id);
      await supabaseAdmin.from("wallet_transactions").insert({
        user_id: wd.user_id,
        amount: -Number(wd.amount),
        kind: "withdrawal",
        description: `উত্তোলন (${wd.method} · ${wd.account_number})`,
      });
    }

    const { error: uErr } = await supabaseAdmin
      .from("withdrawals")
      .update({ status: data.approve ? "approved" : "rejected", processed_at: new Date().toISOString() })
      .eq("id", data.id);
    if (uErr) throw new Error(uErr.message);

    await supabaseAdmin.from("notifications").insert({
      user_id: wd.user_id,
      title: data.approve ? "উত্তোলন অনুমোদিত" : "উত্তোলন বাতিল",
      body: data.approve
        ? `৳${Number(wd.amount)} টাকা ${wd.method} (${wd.account_number}) এ পাঠানো হয়েছে।`
        : data.note || `৳${Number(wd.amount)} টাকার উত্তোলন রিকোয়েস্ট বাতিল করা হয়েছে।`,
      link: "/dashboard",
    });

    return { ok: true };
  });

export const adjustWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { userId: string; amount: number; description: string }) => {
    const amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount === 0) throw new Error("সঠিক পরিমাণ দিন (ঋণাত্মকও দেওয়া যাবে)");
    const description = data.description.trim().slice(0, 200);
    if (!description) throw new Error("কারণ লিখুন");
    return { userId: data.userId, amount, description };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("wallet_balance")
      .eq("id", data.userId)
      .single();
    const balance = Number(profile?.wallet_balance ?? 0);
    const next = balance + data.amount;
    if (next < 0) throw new Error("ব্যালেন্স ঋণাত্মক করা যাবে না");

    await supabaseAdmin.from("profiles").update({ wallet_balance: next }).eq("id", data.userId);
    await supabaseAdmin.from("wallet_transactions").insert({
      user_id: data.userId,
      amount: data.amount,
      kind: "adjustment",
      description: data.description,
    });
    await supabaseAdmin.from("notifications").insert({
      user_id: data.userId,
      title: "ওয়ালেট সমন্বয়",
      body: `${data.amount > 0 ? "+" : ""}৳${data.amount} — ${data.description}`,
      link: "/dashboard",
    });
    return { ok: true };
  });

export const setUserActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { userId: string; isActive: boolean }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("profiles").update({ is_active: data.isActive }).eq("id", data.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { userId: string; makeAdmin: boolean }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.userId === context.userId && !data.makeAdmin) throw new Error("নিজের অ্যাডমিন অধিকার সরানো যাবে না");
    const supabaseAdmin = await adminClient();
    if (data.makeAdmin) {
      const { error } = await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: data.userId, role: "admin" }, { onConflict: "user_id,role" });
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabaseAdmin
        .from("user_roles")
        .delete()
        .eq("user_id", data.userId)
        .eq("role", "admin");
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

export const sendNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { title: string; body: string; userId?: string }) => {
    const title = data.title.trim().slice(0, 120);
    const body = data.body.trim().slice(0, 500);
    if (!title) throw new Error("শিরোনাম লিখুন");
    if (!body) throw new Error("বার্তা লিখুন");
    return { title, body, userId: data.userId ?? "" };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    let targets: string[] = [];
    if (data.userId) {
      targets = [data.userId];
    } else {
      const { data: profiles } = await supabaseAdmin.from("profiles").select("id");
      targets = (profiles ?? []).map((p) => p.id);
    }
    if (targets.length === 0) return { ok: true, sent: 0 };
    const { error } = await supabaseAdmin
      .from("notifications")
      .insert(targets.map((id) => ({ user_id: id, title: data.title, body: data.body, link: "" })));
    if (error) throw new Error(error.message);
    return { ok: true, sent: targets.length };
  });
