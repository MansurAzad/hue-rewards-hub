import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { normalizeBdPhone } from "@/lib/format";

async function assertAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// Staff role (owner decision 2027-01-01): below admin. Staff work orders,
// products, stock, reviews, notifications and courier info; money
// (wallet/withdrawals/transactions/coupons), roles and settings stay
// admin-only. Every server function checks here, not just the UI.
async function actorRole(supabase: SupabaseClient<Database>, userId: string): Promise<"admin" | "staff" | null> {
  const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (isAdmin) return "admin";
  const { data: isStaff } = await supabase.rpc("has_role", { _user_id: userId, _role: "staff" });
  if (isStaff) return "staff";
  return null;
}

async function assertStaffOrAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const role = await actorRole(supabase, userId);
  if (!role) throw new Error("Forbidden");
  return role;
}

// Audit log: who did what in the panel. Best-effort (a log failure must
// not undo a completed money/order action), written with service role.
async function auditLog(
  context: { supabase: SupabaseClient<Database>; userId: string },
  action: string,
  entity = "",
  entityId = "",
  detail = "",
) {
  try {
    const role = (await actorRole(context.supabase, context.userId)) ?? "";
    const { data: me } = await context.supabase
      .from("profiles").select("email").eq("id", context.userId).maybeSingle();
    const supabaseAdmin = await adminClient();
    await supabaseAdmin.from("admin_audit_log" as never).insert({
      actor_id: context.userId,
      actor_email: me?.email ?? "",
      actor_role: role,
      action,
      entity,
      entity_id: String(entityId ?? ""),
      detail: String(detail ?? "").slice(0, 500),
    } as never);
  } catch {
    // never block the real action on audit failure
  }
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

function rpcError(error: { message: string } | null, fallback: string): Error {
  const msg = error?.message ?? "";
  if (/[\u0980-\u09FF]/.test(msg)) return new Error(msg);
  if (/function .* does not exist|schema cache/i.test(msg))
    return new Error("সার্ভারের নতুন ব্যবস্থা এখনো চালু হয়নি (migration চালাতে হবে)।");
  return new Error(fallback);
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
  "commission_min_paid",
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
    if (
      out["commission_every_order"] !== undefined &&
      out["commission_every_order"] !== 0 &&
      out["commission_every_order"] !== 1
    )
      throw new Error("প্রতি অর্ডারে কমিশন: ১ (হ্যাঁ) অথবা ০ (না) দিন");
    // Sanity caps so a typo cannot promise absurd money; the owner's
    // 100/80/50/20/20/20/20/30 = 340 rule itself stays editable (warning
    // is returned by the handler when the total differs from 340).
    for (const key of SETTING_KEYS) {
      if (out[key] !== undefined && out[key] > 100000)
        throw new Error(`${key} অস্বাভাবিক বড় — সংখ্যাটি যাচাই করুন`);
    }
    return out;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const now = new Date().toISOString();
    const rows = Object.entries(data).map(([key, value]) => ({ key, value, updated_at: now }));
    const { error } = await context.supabase.from("commission_settings").upsert(rows);
    if (error) throw new Error(error.message);
    const levelKeys = [
      "level1_fixed", "level2_fixed", "level3_fixed", "level4_fixed",
      "level5_fixed", "level6_fixed", "level7_fixed", "level8_fixed",
    ];
    let warning = "";
    if (levelKeys.every((k) => data[k] !== undefined)) {
      const total = levelKeys.reduce((sum, k) => sum + data[k]!, 0);
      if (total !== 340)
        warning = `সতর্কতা: ৮ লেভেলের মোট এখন ৳${total} (মালিকের নিয়ম ৳৩৪০ = ১০০/৮০/৫০/২০/২০/২০/২০/৩০)। ইচ্ছা করে বদলে থাকলে ঠিক আছে।`;
    }
    await auditLog(context, "রেফারেল নিয়ম বদল", "commission_settings", "", JSON.stringify(data));
    return { ok: true, warning };
  });

export const getAdminData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const role = await assertStaffOrAdmin(context.supabase, context.userId);
    const isStaff = role === "staff";
    const supabase = context.supabase;
    const empty = Promise.resolve({ data: [], error: null }) as never;

    const results = await Promise.all([
      supabase.from("products").select("*").order("created_at", { ascending: false }),
      supabase.from("orders").select("*").order("created_at", { ascending: false }).limit(500),
      supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(1000),
      isStaff ? empty : supabase.from("withdrawals").select("*").order("created_at", { ascending: false }).limit(500),
      isStaff ? empty : supabase.from("wallet_transactions").select("*").order("created_at", { ascending: false }).limit(1000),
      isStaff ? empty : supabase.from("coupons").select("*").order("created_at", { ascending: false }),
      supabase.from("order_items").select("*").limit(3000),
      supabase
        .from("product_reviews")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200),
      isStaff ? empty : supabase.from("user_roles").select("user_id, role"),
      supabase.from("product_groups").select("*").order("sort_order").order("name"),
      supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(500),
      isStaff ? empty : supabase.from("addresses").select("*").order("created_at", { ascending: false }).limit(1000),
      isStaff ? empty : supabase.from("wishlists").select("*").order("created_at", { ascending: false }).limit(1000),
    ]);
    // Groups (20261231010000) and the CRUD lists (20270101060000) are
    // additive; if those policies are not live yet, the panel must still
    // load with empty lists instead of failing every section.
    const failed = results.slice(0, 9).find((r) => r.error);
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
      groupsResult,
      notificationsResult,
      addressesResult,
      wishlistsResult,
    ] = results;
    const groupList = groupsResult.error ? [] : (groupsResult.data ?? []);
    const notificationList = notificationsResult.error ? [] : (notificationsResult.data ?? []);
    const addressList = addressesResult.error ? [] : (addressesResult.data ?? []);
    const wishlistList = wishlistsResult.error ? [] : (wishlistsResult.data ?? []);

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
    const staffIds = new Set((roles ?? []).filter((r) => r.role === "staff").map((r) => r.user_id));
    let auditList: unknown[] = [];
    if (!isStaff) {
      const { data: auditRows } = await supabase
        .from("admin_audit_log" as never).select("*")
        .order("created_at", { ascending: false }).limit(200);
      auditList = (auditRows as unknown[]) ?? [];
    }
    const txList = txs ?? [];
    const wdList = withdrawals ?? [];
    const productList = products ?? [];

    // Exact totals from the database (admin_stats RPC, migration
    // 20261229060000) so headline money figures never silently shrink when
    // the row lists above hit their limits. If the RPC is not live yet,
    // fall back to the list-derived numbers and flag truncation instead.
    type AdminStats = {
      revenue: number; delivered_orders: number; cancelled_orders: number;
      open_orders: number; total_orders: number; total_users: number;
      active_users: number; wallet_liability: number; commission_net: number;
      cashback_net: number; withdrawn_total: number;
      pending_withdrawals: number; pending_withdrawal_amount: number;
    };
    let exact: AdminStats | null = null;
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc("admin_stats" as never, {} as never);
      if (!rpcErr && rpcData) exact = rpcData as AdminStats;
    } catch {
      exact = null;
    }
    const truncated = {
      orders: orderList.length >= 500,
      users: (profiles ?? []).length >= 1000,
      withdrawals: wdList.length >= 500,
      transactions: txList.length >= 1000,
      items: itemList.length >= 3000,
    };

    return {
      products: productList,
      productGroups: groupList,
      orders: orderList,
      orderItems: itemList,
      actorRole: role,
      auditLog: auditList as { id: string; actor_email: string; actor_role: string; action: string; entity: string; entity_id: string; detail: string; created_at: string }[],
      users: (profiles ?? []).map((p) => ({
        ...p,
        wallet_balance: isStaff ? 0 : p.wallet_balance,
        is_admin: adminIds.has(p.id),
        is_staff: staffIds.has(p.id),
      })),
      withdrawals: wdList,
      // reverses_transaction_id (void link) exists in the DB but not yet in
      // the generated types; surface it so the panel can mark voided rows.
      transactions: txList as ((typeof txList)[number] & {
        reverses_transaction_id?: string | null;
      })[],
      notifications: notificationList,
      addresses: addressList,
      wishlists: wishlistList,
      coupons: coupons ?? [],
      reviews: reviews ?? [],
      reports: { byDay: [...byDay.values()], topProducts },
      truncated,
      statsExact: exact !== null,
      stats: {
        revenue: exact ? Number(exact.revenue) : revenue,
        aov: exact
          ? exact.delivered_orders
            ? Math.round(Number(exact.revenue) / exact.delivered_orders)
            : 0
          : delivered.length
            ? Math.round(revenue / delivered.length)
            : 0,
        totalOrders: exact ? exact.total_orders : orderList.length,
        openOrders: exact
          ? exact.open_orders
          : orderList.filter((o) => o.status === "pending" || o.status === "confirmed" || o.status === "shipped")
              .length,
        cancelledOrders: exact
          ? exact.cancelled_orders
          : orderList.filter((o) => o.status === "cancelled").length,
        deliveredOrders: exact ? exact.delivered_orders : delivered.length,
        totalUsers: exact ? exact.total_users : (profiles ?? []).length,
        activeUsers: exact ? exact.active_users : (profiles ?? []).filter((p) => p.is_active).length,
        walletLiability: isStaff ? 0 : exact
          ? Number(exact.wallet_liability)
          : (profiles ?? []).reduce((s, p) => s + Number(p.wallet_balance), 0),
        // Net of reversals: a cancelled delivered order writes negative
        // 'reversal' rows, so commission/cashback must include them.
        commissionPaid: isStaff ? 0 : exact
          ? Number(exact.commission_net)
          : txList
              .filter((t) => t.kind === "referral" || t.kind === "reversal")
              .reduce((s, t) => s + Number(t.amount), 0),
        cashbackPaid: isStaff ? 0 : exact
          ? Number(exact.cashback_net)
          : txList.filter((t) => t.kind === "purchase_cashback").reduce((s, t) => s + Number(t.amount), 0),
        withdrawnTotal: isStaff ? 0 : exact
          ? Number(exact.withdrawn_total)
          : wdList.filter((w) => w.status === "approved").reduce((s, w) => s + Number(w.amount), 0),
        pendingWithdrawals: isStaff ? 0 : exact
          ? exact.pending_withdrawals
          : wdList.filter((w) => w.status === "pending").length,
        pendingWithdrawalAmount: isStaff ? 0 : exact
          ? Number(exact.pending_withdrawal_amount)
          : wdList.filter((w) => w.status === "pending").reduce((s, w) => s + Number(w.amount), 0),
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
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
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
    // Groups are additive (migration 20261231010000); if that table is not
    // live yet, the panel must still load with an empty group list.
    const failed = results.slice(0, -1).find((r) => r.error);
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
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();

    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id, user_id, status, total")
      .eq("id", data.orderId)
      .maybeSingle();
    if (!order) throw new Error("অর্ডার পাওয়া যায়নি");
    // Staff may confirm/ship only; delivered pays commission and
    // cancelled reverses money, so both stay admin-only.
    if (actor === "staff" && !["confirmed", "shipped"].includes(data.status))
      throw new Error("Staff শুধু অর্ডার কনফার্ম ও পাঠানো (shipped) করতে পারবেন। ডেলিভারি/বাতিল Admin করবেন।");
    if (order.status === data.status) {
      // Retry/repair paths (both idempotent in the DB):
      // delivered -> re-attempt commission payout;
      // cancelled -> re-attempt commission reversal + stock restore +
      // coupon release, each exactly once.
      if (data.status === "delivered") {
        const { error: rpcErr } = await supabaseAdmin.rpc("distribute_commissions", { _order_id: data.orderId });
        if (rpcErr) throw rpcError(rpcErr, "কমিশন দেওয়া যায়নি, আবার চেষ্টা করুন");
      }
      if (data.status === "cancelled") {
        const { error: rpcErr } = await supabaseAdmin.rpc("reconcile_cancelled_order" as never, {
          _order_id: data.orderId,
        } as never);
        if (rpcErr) throw rpcError(rpcErr, "বাতিলের মেরামত করা যায়নি, আবার চেষ্টা করুন");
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
      // Exactly-once repair in one DB call: commission reversal (when the
      // order was delivered), stock restore and coupon release. If it
      // fails, the order stays cancelled and the admin can press the
      // retry button on the cancelled order — nothing is silently lost
      // and nothing can be applied twice.
      const { error: recErr } = await supabaseAdmin.rpc("reconcile_cancelled_order" as never, {
        _order_id: data.orderId,
      } as never);
      if (recErr)
        throw rpcError(
          recErr,
          "অর্ডার বাতিল হয়েছে, কিন্তু কমিশন/স্টক/কুপন ফেরত বাকি আছে — বাতিল অর্ডারে 'মেরামত আবার চেষ্টা' চাপুন",
        );
    }

    // History/notification are side records: the status change itself has
    // already committed, so a failure here must not fail the request (the
    // admin would retry and hit the transition guard) — but it must not be
    // silent either. Log with order context (no secrets, no customer data).
    const { error: histErr } = await supabaseAdmin.from("order_status_history").insert({
      order_id: order.id,
      status: data.status,
      note: data.note,
      changed_by: context.userId,
    });
    if (histErr)
      console.error("[updateOrderStatus] order_status_history insert failed", {
        orderId: order.id,
        status: data.status,
        error: histErr.message,
      });

    const STATUS_BN: Record<string, string> = {
      pending: "পেন্ডিং",
      confirmed: "কনফার্ম হয়েছে",
      shipped: "পাঠানো হয়েছে",
      delivered: "ডেলিভারি সম্পন্ন",
      cancelled: "বাতিল হয়েছে",
    };
    const { error: notifErr } = await supabaseAdmin.from("notifications").insert({
      user_id: order.user_id,
      title: `অর্ডার ${STATUS_BN[data.status] ?? data.status}`,
      body: data.note || `আপনার ৳${Number(order.total)} টাকার অর্ডারের স্ট্যাটাস: ${STATUS_BN[data.status]}`,
      link: `/orders/${order.id}`,
    });
    if (notifErr)
      console.error("[updateOrderStatus] notifications insert failed", {
        orderId: order.id,
        status: data.status,
        error: notifErr.message,
      });

    if (data.status === "delivered") {
      const { error: rpcErr } = await supabaseAdmin.rpc("distribute_commissions", { _order_id: data.orderId });
      if (rpcErr)
        throw rpcError(rpcErr, "অর্ডার ডেলিভারি হয়েছে, কিন্তু কমিশন দেওয়া বাকি আছে — 'কমিশন আবার চেষ্টা' চাপুন");
    }
    await auditLog(context, `অর্ডার স্ট্যাটাস: ${order.status} → ${data.status}`, "order", data.orderId);
    return { ok: true };
  });

// Product/avatar images may only be https URLs or same-site paths — never
// javascript:/data:/protocol-relative URLs that could break or hijack pages.
function isSafeImageUrl(url: string): boolean {
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

export const saveProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      id?: string;
      name: string;
      description: string;
      category: string;
      group_id?: string | null;
      price: number;
      compare_at_price: number | null;
      image_url: string;
      image_urls?: string[];
      stock: number;
      is_active: boolean;
      is_featured: boolean;
      commission_enabled?: boolean;
      // Optimistic-lock token: the version the admin form loaded. Optional
      // for back-compat with older clients; when present the update only
      // lands if nobody (another admin, an order's stock decrement) has
      // touched the product since.
      version?: number;
    }) => {
      const name = data.name.trim();
      const description = (data.description ?? "").trim();
      const category = (data.category ?? "").trim();
      const image_url = (data.image_url ?? "").trim();
      const price = Math.round(Number(data.price) * 100) / 100;
      if (name.length < 1 || name.length > 200) throw new Error("পণ্যের নাম ১-২০০ অক্ষরের মধ্যে দিন");
      if (description.length > 5000) throw new Error("বিবরণ সর্বোচ্চ ৫০০০ অক্ষর হতে পারবে");
      if (category.length > 100) throw new Error("ক্যাটাগরি সর্বোচ্চ ১০০ অক্ষর হতে পারবে");
      if (!Number.isFinite(price) || price <= 0 || price > 10000000) throw new Error("সঠিক দাম দিন");
      if (
        data.compare_at_price !== null &&
        data.compare_at_price !== undefined &&
        (!Number.isFinite(Number(data.compare_at_price)) ||
          Number(data.compare_at_price) < 0 ||
          Number(data.compare_at_price) > 10000000)
      )
        throw new Error("আগের দাম সঠিকভাবে দিন");
      if (image_url.length > 1000) throw new Error("ছবির লিংক অনেক বড়");
      if (image_url && !isSafeImageUrl(image_url))
        throw new Error("ছবির লিংক https:// দিয়ে শুরু হতে হবে, অথবা সাইটের নিজের /images/... পথ দিন");
      const image_urls = [...new Set((data.image_urls ?? []).map((u) => (u ?? "").trim()).filter(Boolean))];
      if (image_urls.length > 10) throw new Error("সর্বোচ্চ ১০টি ছবি দেওয়া যাবে");
      for (const u of image_urls) {
        if (u.length > 1000 || !isSafeImageUrl(u))
          throw new Error("প্রতিটি ছবির লিংক https:// দিয়ে শুরু হতে হবে, অথবা সাইটের নিজের /images/... পথ দিন");
      }
      const stock = Math.floor(Number(data.stock));
      if (!Number.isFinite(stock) || stock < 0 || stock > 1000000) throw new Error("সঠিক স্টক সংখ্যা দিন");
      if (
        data.version !== undefined &&
        (!Number.isInteger(data.version) || data.version < 0)
      )
        throw new Error("পণ্যের তথ্য পুরনো হয়ে গেছে — পেজটি reload করে আবার চেষ্টা করুন");
      return { ...data, name, description, category, image_url: image_urls[0] ?? image_url, image_urls, price, stock };
    },
  )
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    // Group is the managed form of category: keep products.category in sync
    // with the group name so the storefront filter keeps working. A typed
    // category with no group chosen finds or creates that group.
    let groupId: string | null = data.group_id ?? null;
    let category = data.category.trim();
    if (groupId) {
      const { data: group, error: gErr } = await supabaseAdmin
        .from("product_groups")
        .select("id, name")
        .eq("id", groupId)
        .maybeSingle();
      if (gErr) throw new Error(gErr.message);
      if (!group) throw new Error("নির্বাচিত গ্রুপটি পাওয়া যায়নি, আবার বেছে নিন");
      category = group.name;
    } else if (category) {
      const { data: existing } = await supabaseAdmin
        .from("product_groups")
        .select("id, name")
        .ilike("name", category)
        .maybeSingle();
      if (existing) {
        groupId = existing.id;
        category = existing.name;
      } else {
        const { data: created, error: cErr } = await supabaseAdmin
          .from("product_groups")
          .insert({ name: category })
          .select("id")
          .single();
        if (cErr) throw new Error(cErr.message);
        groupId = created.id;
      }
    }
    const row = {
      name: data.name.trim(),
      description: data.description.trim(),
      category,
      group_id: groupId,
      price: Number(data.price),
      compare_at_price: data.compare_at_price ? Number(data.compare_at_price) : null,
      image_url: (data.image_urls?.[0] ?? data.image_url).trim(),
      image_urls: data.image_urls ?? [],
      stock: Math.max(0, Math.floor(Number(data.stock) || 0)),
      is_active: data.is_active,
      is_featured: data.is_featured,
      // Staff cannot change the commission toggle (money rule, admin-only):
      // keep the existing value, new products default off.
      commission_enabled:
        actor === "staff"
          ? data.id
            ? ((await supabaseAdmin.from("products").select("commission_enabled").eq("id", data.id).maybeSingle()).data?.commission_enabled ?? false)
            : false
          : (data.commission_enabled ?? false),
      updated_at: new Date().toISOString(),
    };
    if (!data.id) {
      const { error } = await supabaseAdmin.from("products").insert(row);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    let query = supabaseAdmin.from("products").update(row).eq("id", data.id);
    if (data.version !== undefined) query = query.eq("version", data.version);
    const { data: updated, error } = await query.select("id");
    if (error) throw new Error(error.message);
    if (!updated || updated.length === 0)
      throw new Error(
        "পণ্যটি এরই মধ্যে বদলে গেছে (অন্য কেউ edit করেছেন, অথবা অর্ডারে স্টক বদলেছে) — পেজটি reload করে নতুন তথ্য দেখে আবার সেভ করুন",
      );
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

// Permanent delete, guarded: a product that appears in any order can never
// be hard-deleted (order history must stay intact) — deactivate it instead.
export const hardDeleteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { count, error: cErr } = await supabaseAdmin
      .from("order_items")
      .select("id", { count: "exact", head: true })
      .eq("product_id", data.id);
    if (cErr) throw new Error(cErr.message);
    if ((count ?? 0) > 0)
      throw new Error(
        "এই পণ্যটি অর্ডারে ব্যবহৃত হয়েছে, তাই পুরোপুরি মোছা যাবে না। দোকান থেকে সরাতে 'নিষ্ক্রিয়' করুন।",
      );
    const { error } = await supabaseAdmin.from("products").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setProductActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; is_active: boolean }) => data)
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin
      .from("products")
      .update({ is_active: data.is_active, updated_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Copy a product as a new inactive draft, so the owner can edit the copy
// without touching the live one.
export const duplicateProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { data: src, error: sErr } = await supabaseAdmin
      .from("products")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (sErr) throw new Error(sErr.message);
    if (!src) throw new Error("পণ্যটি পাওয়া যায়নি");
    const { error } = await supabaseAdmin.from("products").insert({
      name: `${src.name} (কপি)`.slice(0, 200),
      description: src.description,
      category: src.category,
      group_id: src.group_id,
      price: src.price,
      compare_at_price: src.compare_at_price,
      image_url: src.image_url,
      image_urls: src.image_urls ?? [],
      stock: src.stock,
      commission_enabled: src.commission_enabled ?? false,
      is_active: false,
      is_featured: false,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Move one product to a group (or out of all groups) without opening the
// full edit form. Category text follows the group name.
export const setProductGroup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; group_id: string | null }) => data)
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    let category = "";
    if (data.group_id) {
      const { data: group, error: gErr } = await supabaseAdmin
        .from("product_groups")
        .select("name")
        .eq("id", data.group_id)
        .maybeSingle();
      if (gErr) throw new Error(gErr.message);
      if (!group) throw new Error("গ্রুপটি পাওয়া যায়নি");
      category = group.name;
    }
    const { error } = await supabaseAdmin
      .from("products")
      .update({ group_id: data.group_id, category, updated_at: new Date().toISOString() })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Create or rename a group. Renaming also updates the category text of its
// products, so the storefront group filter follows immediately.
export const saveProductGroup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id?: string; name: string; sort_order?: number; is_active?: boolean }) => {
    const name = (data.name ?? "").trim();
    if (name.length < 1 || name.length > 100) throw new Error("গ্রুপের নাম ১-১০০ অক্ষরের মধ্যে দিন");
    return { ...data, name };
  })
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const row = {
      name: data.name,
      ...(data.sort_order !== undefined ? { sort_order: Math.floor(Number(data.sort_order) || 0) } : {}),
      ...(data.is_active !== undefined ? { is_active: data.is_active } : {}),
      updated_at: new Date().toISOString(),
    };
    const dup = await supabaseAdmin
      .from("product_groups")
      .select("id")
      .ilike("name", data.name)
      .maybeSingle();
    if (dup.data && dup.data.id !== data.id)
      throw new Error("এই নামে একটি গ্রুপ আগেই আছে");
    if (data.id) {
      const { error } = await supabaseAdmin.from("product_groups").update(row).eq("id", data.id);
      if (error) throw new Error(error.message);
      const { error: pErr } = await supabaseAdmin
        .from("products")
        .update({ category: data.name })
        .eq("group_id", data.id);
      if (pErr) throw new Error(pErr.message);
    } else {
      const { error } = await supabaseAdmin.from("product_groups").insert(row);
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

// Delete a group: its products stay, they just leave the group.
export const deleteProductGroup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error: pErr } = await supabaseAdmin
      .from("products")
      .update({ group_id: null, category: "" })
      .eq("group_id", data.id);
    if (pErr) throw new Error(pErr.message);
    const { error } = await supabaseAdmin.from("product_groups").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adjustStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; stock: number; version?: number }) => {
    const stock = Math.max(0, Math.floor(Number(data.stock)));
    if (!Number.isFinite(stock)) throw new Error("সঠিক স্টক সংখ্যা দিন");
    if (data.version !== undefined && (!Number.isInteger(data.version) || data.version < 0))
      throw new Error("পণ্যের তথ্য পুরনো হয়ে গেছে — পেজটি reload করে আবার চেষ্টা করুন");
    return { id: data.id, stock, version: data.version };
  })
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    let query = supabaseAdmin.from("products").update({ stock: data.stock }).eq("id", data.id);
    if (data.version !== undefined) query = query.eq("version", data.version);
    const { data: updated, error } = await query.select("id");
    if (error) throw new Error(error.message);
    if (!updated || updated.length === 0)
      throw new Error(
        "স্টক এরই মধ্যে বদলে গেছে (অন্য কেউ edit করেছেন, অথবা অর্ডারে স্টক বদলেছে) — পেজটি reload করে নতুন স্টক দেখে আবার চেষ্টা করুন",
      );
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
    await auditLog(context, "কুপন সংরক্ষণ", "coupon", data.id ?? "", data.code ?? "");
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
    await auditLog(context, "কুপন মোছা", "coupon", data.id);
    return { ok: true };
  });

export const processWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; approve: boolean; note?: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    // One DB transaction: pending lock + conditional debit + ledger +
    // status + notification. A double-click/second admin cannot double-pay.
    const { error } = await supabaseAdmin.rpc("process_withdrawal" as never, {
      _withdrawal_id: data.id,
      _approve: data.approve,
      _note: (data.note ?? "").trim().slice(0, 300),
    } as never);
    if (error) throw rpcError(error, "উত্তোলন প্রসেস করা যায়নি, আবার চেষ্টা করুন");
    await auditLog(context, data.approve ? "উত্তোলন অনুমোদন" : "উত্তোলন বাতিল", "withdrawal", data.id);
    return { ok: true };
  });

export const adjustWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { userId: string; amount: number; description: string }) => {
    const amount = Math.round(Number(data.amount) * 100) / 100;
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 10000000)
      throw new Error("সঠিক পরিমাণ দিন (ঋণাত্মকও দেওয়া যাবে)");
    const description = data.description.trim().slice(0, 200);
    if (!description) throw new Error("কারণ লিখুন");
    return { userId: data.userId, amount, description };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    // Atomic: row lock + balance check + update + ledger + notification.
    const { error } = await supabaseAdmin.rpc("adjust_wallet" as never, {
      _user_id: data.userId,
      _amount: data.amount,
      _description: data.description,
    } as never);
    if (error) throw rpcError(error, "ওয়ালেট সমন্বয় করা যায়নি, আবার চেষ্টা করুন");
    await auditLog(context, "ম্যানুয়াল কমিশন/ওয়ালেট সমন্বয়", "user", data.userId, `${data.amount} — ${data.description}`);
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
    await auditLog(context, data.isActive ? "ইউজার অ্যাক্টিভ" : "ইউজার ইনঅ্যাক্টিভ", "user", data.userId);
    return { ok: true };
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { userId: string; role?: "admin" | "staff" | "none"; makeAdmin?: boolean }) => ({
    userId: data.userId,
    role: data.role ?? (data.makeAdmin ? "admin" : "none"),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.userId === context.userId && data.role !== "admin")
      throw new Error("নিজের অ্যাডমিন অধিকার সরানো যাবে না");
    const supabaseAdmin = await adminClient();
    // Remove both elevated roles first, then add the chosen one, so a
    // user is never admin+staff at once by accident.
    const { error: delErr } = await supabaseAdmin
      .from("user_roles").delete().eq("user_id", data.userId).in("role", ["admin", "staff"]);
    if (delErr) throw new Error(delErr.message);
    if (data.role !== "none") {
      const { error } = await supabaseAdmin
        .from("user_roles")
        .upsert({ user_id: data.userId, role: data.role }, { onConflict: "user_id,role" });
      if (error) throw new Error(error.message);
    }
    await auditLog(context, `ভূমিকা বদল: ${data.role}`, "user", data.userId);
    return { ok: true };
  });

export const createUserByAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      fullName: string;
      email: string;
      password: string;
      phone?: string;
      referrer?: string;
      role: "user" | "admin" | "staff";
      isActive: boolean;
    }) => {
      const fullName = (data.fullName ?? "").trim().slice(0, 100);
      if (fullName.length < 2) throw new Error("নাম সঠিকভাবে লিখুন");
      const email = (data.email ?? "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
        throw new Error("সঠিক ইমেইল ঠিকানা দিন");
      const password = data.password ?? "";
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password))
        throw new Error("পাসওয়ার্ড দুর্বল: কমপক্ষে ৮ অক্ষর, ইংরেজি অক্ষর ও সংখ্যা দুটোই থাকতে হবে");
      const phone = normalizeBdPhone((data.phone ?? "").trim().slice(0, 20));
      if (phone && !/^01[3-9]\d{8}$/.test(phone))
        throw new Error("মোবাইল নম্বর সঠিকভাবে দিন (01XXXXXXXXX), অথবা ঘরটি খালি রাখুন");
      const referrer = (data.referrer ?? "").trim().slice(0, 200);
      const role = data.role === "admin" ? "admin" : data.role === "staff" ? "staff" : "user";
      return { fullName, email, password, phone, referrer, role, isActive: !!data.isActive };
    },
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();

    // Duplicate email check first (profiles mirrors auth emails).
    const { data: existing } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .ilike("email", data.email)
      .maybeSingle();
    if (existing) throw new Error("এই ইমেইল দিয়ে আগেই একটি অ্যাকাউন্ট আছে");
    if (data.phone) {
      const { data: phoneTaken } = await supabaseAdmin
        .from("profiles").select("id, full_name").eq("phone", data.phone).maybeSingle();
      if (phoneTaken)
        throw new Error(`এই মোবাইল নম্বর দিয়ে আগেই একটি অ্যাকাউন্ট আছে (${phoneTaken.full_name || "নামহীন"})। এক নম্বরে একটাই অ্যাকাউন্ট হবে।`);
    }

    // Resolve referrer by referral code or email, before creating.
    let referrerCode = "";
    if (data.referrer) {
      const byCode = await supabaseAdmin
        .from("profiles")
        .select("id, referral_code, email")
        .ilike("referral_code", data.referrer)
        .maybeSingle();
      const ref =
        byCode.data ??
        (
          await supabaseAdmin
            .from("profiles")
            .select("id, referral_code, email")
            .ilike("email", data.referrer)
            .maybeSingle()
        ).data;
      if (!ref) throw new Error("রেফারার পাওয়া যায়নি — সঠিক রেফারেল কোড বা ইমেইল দিন, অথবা ঘরটি খালি রাখুন");
      if (ref.email.toLowerCase() === data.email)
        throw new Error("নিজেকে নিজের রেফারার করা যাবে না");
      referrerCode = ref.referral_code;
    }

    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: {
        full_name: data.fullName,
        phone: data.phone,
        ...(referrerCode ? { referral_code: referrerCode } : {}),
      },
    });
    if (createError || !created?.user) {
      const msg = createError?.message ?? "";
      if (/already|exists|registered/i.test(msg))
        throw new Error("এই ইমেইল দিয়ে আগেই একটি অ্যাকাউন্ট আছে");
      if (/password/i.test(msg))
        throw new Error("পাসওয়ার্ড দুর্বল: কমপক্ষে ৮ অক্ষর, ইংরেজি অক্ষর ও সংখ্যা দুটোই থাকতে হবে");
      throw new Error("ইউজার তৈরি করা যায়নি, আবার চেষ্টা করুন");
    }
    const newId = created.user.id;

    try {
      // Trigger made profile + referral code + 'user' role; verify and
      // apply name/phone/active exactly as the admin entered.
      const { data: profile, error: profileError } = await supabaseAdmin
        .from("profiles")
        .update({ full_name: data.fullName, phone: data.phone, email: data.email, is_active: data.isActive })
        .eq("id", newId)
        .select("id, referral_code, referred_by")
        .single();
      if (profileError || !profile) throw new Error("profile");
      if (data.role !== "user") {
        const { error: roleError } = await supabaseAdmin
          .from("user_roles")
          .upsert({ user_id: newId, role: data.role as "admin" | "staff" }, { onConflict: "user_id,role" });
        if (roleError) throw new Error("role");
      }
      await auditLog(context, `ইউজার তৈরি (${data.role})`, "user", newId, data.email);
      return {
        ok: true,
        email: data.email,
        role: data.role,
        referralCode: profile.referral_code,
      };
    } catch {
      // Roll back the half-made account.
      await supabaseAdmin.auth.admin.deleteUser(newId).catch(() => undefined);
      throw new Error("ইউজার তৈরি সম্পূর্ণ হয়নি, আবার চেষ্টা করুন");
    }
  });

export const sendNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { title: string; body: string; userId?: string; link?: string }) => {
    const title = data.title.trim().slice(0, 120);
    const body = data.body.trim().slice(0, 500);
    if (!title) throw new Error("শিরোনাম লিখুন");
    if (!body) throw new Error("বার্তা লিখুন");
    const link = (data.link ?? "").trim().slice(0, 300);
    if (link && !link.startsWith("/"))
      throw new Error("লিংক সাইটের নিজের পথ হতে হবে (যেমন /dashboard)");
    return { title, body, userId: data.userId ?? "", link };
  })
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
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
      .insert(targets.map((id) => ({ user_id: id, title: data.title, body: data.body, link: data.link })));
    if (error) throw new Error(error.message);
    return { ok: true, sent: targets.length };
  });

const SITE_SETTING_KEYS = [
  "show_splash","show_hero","hero_title","hero_subtitle","show_featured","featured_title",
  "show_products","products_title","show_group_filter","show_footer",
  "show_benefits","show_how_order","show_faq","show_cta","coupons_enabled","registration_enabled","withdrawals_enabled","default_theme",
] as const;

export const saveSiteSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { settings: Record<string, string> }) => {
    const settings: Record<string, string> = {};
    for (const key of SITE_SETTING_KEYS) {
      const v = data.settings?.[key];
      if (v === undefined) continue;
      const value = String(v).trim().slice(0, 300);
      settings[key] = key === "default_theme" ? (value === "dark" ? "dark" : "light") : key.endsWith("_title") || key.endsWith("_subtitle") ? value : value === "1" ? "1" : "0";
    }
    return { settings };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const rows = Object.entries(data.settings).map(([key, value]) => ({
      key, value, updated_at: new Date().toISOString(),
    }));
    if (rows.length === 0) return { ok: true };
    const { error } = await supabaseAdmin.from("site_settings").upsert(rows, { onConflict: "key" });
    if (error) throw new Error(error.message);
    await auditLog(context, "সাইট সেটিংস বদল", "site_settings", "", Object.keys(data.settings).join(","));
    return { ok: true };
  });

// Full data backup download (nine-risk audit 2027-01-01): the free
// Supabase plan has no automatic backup, so the admin can download every
// business table as one JSON file and keep it somewhere safe (Drive/PC).
// Admin-only, service-role read, paged so nothing is truncated.
export const getBackupData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    // Every public table in the live database (verified 2027-01-01). The
    // wishlist table is `wishlists` — the earlier `wishlist_items` name
    // made the whole backup fail before any file was produced.
    const tables = [
      "profiles", "user_roles", "products", "product_groups", "orders",
      "order_items", "order_status_history", "wallet_transactions",
      "withdrawals", "coupons", "commission_settings", "site_settings",
      "product_reviews", "addresses", "notifications", "wishlists",
    ] as const;
    const out: Record<string, unknown[]> = {};
    const rowCounts: Record<string, number> = {};
    for (const table of tables) {
      const rows: unknown[] = [];
      // Stable order by primary key so paging can never skip or repeat a
      // row when a table grows past one page.
      const pk = table === "commission_settings" || table === "site_settings" ? "key" : "id";
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabaseAdmin
          .from(table as never)
          .select("*")
          .order(pk as never, { ascending: true })
          .range(from, from + 999);
        if (error)
          throw new Error(
            `ব্যাকআপ তৈরি করা যায়নি (${table} টেবিল পড়তে সমস্যা হয়েছে)। আবার চেষ্টা করুন; বারবার হলে জানান।`,
          );
        rows.push(...((data ?? []) as unknown[]));
        if (!data || data.length < 1000) break;
      }
      out[table] = rows;
      rowCounts[table] = rows.length;
    }
    return JSON.stringify({
      generated_at: new Date().toISOString(),
      row_counts: rowCounts,
      tables: out,
    });
  });

// Reconcile / health report (reels audit 2027-01-01): read-only counts an
// admin can eyeball in Settings to spot money drift early. Nothing here
// repairs anything — fixes stay deliberate (order retry buttons, wallet
// adjustment), so a surprising number is investigated, not auto-hidden.
export const getReconcileReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();

    async function pageAll<T>(
      table: "profiles" | "wallet_transactions",
      columns: string,
    ): Promise<T[]> {
      const rows: T[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabaseAdmin
          .from(table)
          .select(columns)
          .range(from, from + 999);
        if (error) throw new Error(error.message);
        rows.push(...((data ?? []) as T[]));
        if (!data || data.length < 1000) break;
      }
      return rows;
    }

    const [profiles, txs] = await Promise.all([
      pageAll<{ id: string; wallet_balance: number }>("profiles", "id, wallet_balance"),
      pageAll<{ user_id: string; amount: number }>("wallet_transactions", "user_id, amount"),
    ]);
    // Ledger amounts are signed (withdrawal/reversal rows are negative), so
    // each wallet balance must equal the sum of that user's ledger rows.
    const ledgerSum = new Map<string, number>();
    for (const tx of txs)
      ledgerSum.set(tx.user_id, (ledgerSum.get(tx.user_id) ?? 0) + Number(tx.amount));
    let walletMismatches = 0;
    for (const p of profiles) {
      const expected = ledgerSum.get(p.id) ?? 0;
      if (Math.abs(Number(p.wallet_balance) - expected) > 0.005) walletMismatches += 1;
    }

    async function countWhere(
      build: (
        q: ReturnType<typeof supabaseAdmin.from>,
      ) => PromiseLike<{ count: number | null; error: { message: string } | null }>,
      table: "orders" | "products",
    ): Promise<number> {
      const { count, error } = await build(
        supabaseAdmin.from(table).select("id", { count: "exact", head: true }) as never,
      );
      if (error) throw new Error(error.message);
      return count ?? 0;
    }

    async function pendingOldest(table: "orders" | "withdrawals") {
      const { count, error } = await supabaseAdmin
        .from(table)
        .select("id", { count: "exact", head: true })
        .eq("status", "pending");
      if (error) throw new Error(error.message);
      let oldestAt: string | null = null;
      if ((count ?? 0) > 0) {
        const { data, error: oErr } = await supabaseAdmin
          .from(table)
          .select("created_at")
          .eq("status", "pending")
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        if (oErr) throw new Error(oErr.message);
        oldestAt = data?.created_at ?? null;
      }
      return {
        count: count ?? 0,
        oldestAt,
        oldestAgeDays: oldestAt
          ? Math.max(0, Math.floor((Date.now() - new Date(oldestAt).getTime()) / 86_400_000))
          : null,
      };
    }

    const [deliveredUnpaid, cancelledUnrestored, negativeStock, pendingWithdrawals, pendingOrders] =
      await Promise.all([
        countWhere(
          (q) => q.eq("status", "delivered").eq("commissions_paid", false),
          "orders",
        ),
        // Cancelled but stock not restored, commission not reversed, or a
        // used coupon not released — the cancelled order's retry button
        // (reconcile_cancelled_order) repairs each exactly once.
        countWhere(
          (q) =>
            q
              .eq("status", "cancelled")
              .or("stock_restored.eq.false,commissions_paid.eq.true,and(coupon_code.neq.,coupon_released.eq.false)"),
          "orders",
        ),
        countWhere((q) => q.lt("stock", 0), "products"),
        pendingOldest("withdrawals"),
        pendingOldest("orders"),
      ]);

    return {
      generatedAt: new Date().toISOString(),
      walletMismatches,
      deliveredUnpaidCommission: deliveredUnpaid,
      cancelledUnrestored,
      negativeStock,
      pendingWithdrawals,
      pendingOrders,
    };
  });

/* ============================================================================
   Admin full CRUD (owner order 2027-01-01, migration 20270101060000).
   Every function re-checks admin on the server. Money/stock moves go
   through the single-transaction RPCs; plain records (profile, address,
   notification, review, history note) are direct service-role writes.
   Hard delete is used only where nothing financial depends on the row;
   otherwise void/reversal/cancel keeps the ledger balancing.
   ============================================================================ */

const phoneOk = (phone: string) => /^[+0-9][0-9\s-]{9,18}$/.test(phone);

export const createManualOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      userId: string;
      customerName: string;
      phone: string;
      address: string;
      note?: string;
      insideDhaka: boolean;
      deliveryCharge: number | null;
      items: { id: string; quantity: number }[];
    }) => {
      const customerName = (data.customerName ?? "").trim().slice(0, 100);
      const phone = (data.phone ?? "").trim().slice(0, 20);
      const address = (data.address ?? "").trim().slice(0, 500);
      if (!data.userId) throw new Error("তালিকা থেকে ইউজার বেছে নিন");
      if (customerName.length < 2) throw new Error("ক্রেতার নাম লিখুন");
      if (!phoneOk(phone)) throw new Error("সঠিক মোবাইল নম্বর দিন");
      if (address.length < 5) throw new Error("ঠিকানা লিখুন");
      const items = (data.items ?? [])
        .map((i) => ({ id: i.id, quantity: Math.floor(Number(i.quantity)) }))
        .filter((i) => i.id && i.quantity >= 1 && i.quantity <= 99);
      if (items.length === 0) throw new Error("কমপক্ষে একটি পণ্য বেছে নিন");
      let deliveryCharge: number | null = null;
      if (data.deliveryCharge !== null && data.deliveryCharge !== undefined) {
        deliveryCharge = Math.round(Number(data.deliveryCharge) * 100) / 100;
        if (!Number.isFinite(deliveryCharge) || deliveryCharge < 0 || deliveryCharge > 100000)
          throw new Error("সঠিক ডেলিভারি চার্জ দিন, অথবা ঘরটি খালি রাখুন (নিয়ম অনুযায়ী হবে)");
      }
      return {
        userId: data.userId,
        customerName,
        phone,
        address,
        note: (data.note ?? "").trim().slice(0, 300),
        insideDhaka: !!data.insideDhaka,
        deliveryCharge,
        items,
      };
    },
  )
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { data: res, error } = await supabaseAdmin.rpc("admin_create_order" as never, {
      _user_id: data.userId,
      _name: data.customerName,
      _phone: data.phone,
      _address: data.address,
      _note: data.note,
      _inside_dhaka: data.insideDhaka,
      _delivery_charge: data.deliveryCharge,
      _items: data.items,
    } as never);
    if (error) throw rpcError(error, "ম্যানুয়াল অর্ডার তৈরি করা যায়নি, আবার চেষ্টা করুন");
    return res as { order_id: string; total: number };
  });

export const updateOrderInfo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      orderId: string;
      customerName: string;
      phone: string;
      address: string;
      note?: string;
      insideDhaka: boolean;
      deliveryCharge: number;
    }) => {
      const customerName = (data.customerName ?? "").trim().slice(0, 100);
      const phone = (data.phone ?? "").trim().slice(0, 20);
      const address = (data.address ?? "").trim().slice(0, 500);
      if (customerName.length < 2) throw new Error("ক্রেতার নাম লিখুন");
      if (!phoneOk(phone)) throw new Error("সঠিক মোবাইল নম্বর দিন");
      if (address.length < 5) throw new Error("ঠিকানা লিখুন");
      const deliveryCharge = Math.round(Number(data.deliveryCharge) * 100) / 100;
      if (!Number.isFinite(deliveryCharge) || deliveryCharge < 0 || deliveryCharge > 100000)
        throw new Error("সঠিক ডেলিভারি চার্জ দিন");
      return {
        orderId: data.orderId,
        customerName,
        phone,
        address,
        note: (data.note ?? "").trim().slice(0, 300),
        insideDhaka: !!data.insideDhaka,
        deliveryCharge,
      };
    },
  )
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.rpc("admin_update_order" as never, {
      _order_id: data.orderId,
      _name: data.customerName,
      _phone: data.phone,
      _address: data.address,
      _note: data.note,
      _inside_dhaka: data.insideDhaka,
      _delivery_charge: data.deliveryCharge,
    } as never);
    if (error) throw rpcError(error, "অর্ডার edit করা যায়নি, আবার চেষ্টা করুন");
    await auditLog(context, "অর্ডারের তথ্য edit", "order", data.orderId);
    return { ok: true };
  });

export const setOrderItems = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      orderId: string;
      items: { productId: string; quantity: number; unitPrice: number }[];
    }) => {
      const items = (data.items ?? []).map((i) => ({
        product_id: i.productId,
        quantity: Math.floor(Number(i.quantity)),
        unit_price: Math.round(Number(i.unitPrice) * 100) / 100,
      }));
      if (items.length === 0)
        throw new Error("অর্ডারে কমপক্ষে একটি পণ্য রাখুন — পুরো অর্ডার সরাতে বাতিল করুন");
      for (const i of items) {
        if (!i.product_id) throw new Error("পণ্য বেছে নিন");
        if (!Number.isFinite(i.quantity) || i.quantity < 1 || i.quantity > 99)
          throw new Error("প্রতিটি পণ্যের পরিমাণ ১-৯৯ এর মধ্যে দিন");
        if (!Number.isFinite(i.unit_price) || i.unit_price < 0 || i.unit_price > 10000000)
          throw new Error("প্রতিটি পণ্যের সঠিক দাম দিন");
      }
      return { orderId: data.orderId, items };
    },
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.rpc("admin_set_order_items" as never, {
      _order_id: data.orderId,
      _items: data.items,
    } as never);
    if (error) throw rpcError(error, "অর্ডারের পণ্য edit করা যায়নি, আবার চেষ্টা করুন");
    return { ok: true };
  });

export const deleteOrderAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { orderId: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.rpc("admin_delete_order" as never, {
      _order_id: data.orderId,
    } as never);
    if (error) throw rpcError(error, "অর্ডার মোছা যায়নি, আবার চেষ্টা করুন");
    await auditLog(context, "অর্ডার মোছা", "order", data.orderId);
    return { ok: true };
  });

export const updateHistoryNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; note: string }) => ({
    id: data.id,
    note: (data.note ?? "").trim().slice(0, 300),
  }))
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    // Only the note text is editable — status, time and who changed it are
    // the audit trail and stay untouched.
    const { error } = await supabaseAdmin
      .from("order_status_history")
      .update({ note: data.note })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteHistoryEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("order_status_history").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateUserProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { userId: string; fullName: string; phone: string }) => {
    const fullName = (data.fullName ?? "").trim().slice(0, 100);
    const phone = normalizeBdPhone((data.phone ?? "").trim().slice(0, 20));
    if (fullName.length < 2) throw new Error("নাম সঠিকভাবে লিখুন");
    if (phone && !/^01[3-9]\d{8}$/.test(phone)) throw new Error("মোবাইল নম্বর সঠিকভাবে দিন (01XXXXXXXXX), অথবা ঘরটি খালি রাখুন");
    return { userId: data.userId, fullName, phone };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin
      .from("profiles")
      .update({ full_name: data.fullName, phone: data.phone })
      .eq("id", data.userId);
    if (error) {
      if (/profiles_phone_unique|duplicate key/i.test(error.message))
        throw new Error("এই মোবাইল নম্বর দিয়ে আগেই অন্য একটি অ্যাকাউন্ট আছে। এক নম্বরে একটাই অ্যাকাউন্ট হবে।");
      throw new Error(error.message);
    }
    return { ok: true };
  });

// Hard-delete a user only when nothing financial or structural depends on
// them. Otherwise refuse in Bangla and point at deactivate, so order /
// wallet / referral history can never be orphaned.
export const deleteUserAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { userId: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.userId === context.userId) throw new Error("নিজের অ্যাকাউন্ট মোছা যাবে না");
    const supabaseAdmin = await adminClient();
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, wallet_balance")
      .eq("id", data.userId)
      .maybeSingle();
    if (!profile) throw new Error("ইউজার পাওয়া যায়নি");
    const counts = await Promise.all([
      supabaseAdmin.from("orders").select("id", { count: "exact", head: true }).eq("user_id", data.userId),
      supabaseAdmin.from("wallet_transactions").select("id", { count: "exact", head: true }).eq("user_id", data.userId),
      supabaseAdmin.from("withdrawals").select("id", { count: "exact", head: true }).eq("user_id", data.userId),
      supabaseAdmin.from("profiles").select("id", { count: "exact", head: true }).eq("referred_by", data.userId),
      supabaseAdmin.from("user_roles").select("id", { count: "exact", head: true }).eq("user_id", data.userId).eq("role", "admin"),
    ]);
    const [orders = 0, txs = 0, wds = 0, downline = 0, adminRole = 0] = counts.map(
      (c) => c.count ?? 0,
    );
    const blockers: string[] = [];
    if (adminRole > 0) blockers.push("তিনি Admin (আগে অ্যাডমিন অধিকার সরান)");
    if (orders > 0) blockers.push(`${orders}টি অর্ডার আছে`);
    if (txs > 0) blockers.push(`${txs}টি ওয়ালেট লেনদেন আছে`);
    if (wds > 0) blockers.push(`${wds}টি উত্তোলন রেকর্ড আছে`);
    if (downline > 0) blockers.push(`${downline} জন তার রেফারেলে যোগ দিয়েছেন`);
    if (Number(profile.wallet_balance) !== 0)
      blockers.push(`ওয়ালেটে ৳${Number(profile.wallet_balance)} ব্যালেন্স আছে`);
    if (blockers.length > 0)
      throw new Error(
        `এই ইউজারকে পুরোপুরি মোছা যাবে না, কারণ ${blockers.join(", ")}। হিসাবের রেকর্ড রাখতে মোছার বদলে "ইনঅ্যাক্টিভ করুন" ব্যবহার করুন।`,
      );
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error("ইউজার মোছা যায়নি, আবার চেষ্টা করুন");
    await auditLog(context, "ইউজার মোছা", "user", data.userId, profile.full_name ?? "");
    return { ok: true };
  });

export const saveAddressAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      id?: string;
      userId: string;
      label: string;
      fullName: string;
      phone: string;
      address: string;
      city: string;
      insideDhaka: boolean;
      isDefault: boolean;
    }) => {
      const fullName = (data.fullName ?? "").trim().slice(0, 100);
      const phone = (data.phone ?? "").trim().slice(0, 20);
      const address = (data.address ?? "").trim().slice(0, 500);
      if (!data.userId) throw new Error("ইউজার বেছে নিন");
      if (fullName.length < 2) throw new Error("নাম লিখুন");
      if (phone && !phoneOk(phone)) throw new Error("সঠিক মোবাইল নম্বর দিন");
      if (address.length < 5) throw new Error("ঠিকানা লিখুন");
      return {
        id: data.id ?? "",
        userId: data.userId,
        label: (data.label ?? "").trim().slice(0, 50) || "বাসা",
        fullName,
        phone,
        address,
        city: (data.city ?? "").trim().slice(0, 100),
        insideDhaka: !!data.insideDhaka,
        isDefault: !!data.isDefault,
      };
    },
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const row = {
      user_id: data.userId,
      label: data.label,
      full_name: data.fullName,
      phone: data.phone,
      address: data.address,
      city: data.city,
      is_inside_dhaka: data.insideDhaka,
      is_default: data.isDefault,
      updated_at: new Date().toISOString(),
    };
    if (data.isDefault) {
      // One default per user.
      await supabaseAdmin
        .from("addresses")
        .update({ is_default: false })
        .eq("user_id", data.userId);
    }
    const { error } = data.id
      ? await supabaseAdmin.from("addresses").update(row).eq("id", data.id)
      : await supabaseAdmin.from("addresses").insert(row);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteAddressAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("addresses").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteWishlistAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("wishlists").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const updateWalletTxNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; description: string }) => {
    const description = (data.description ?? "").trim().slice(0, 200);
    if (!description) throw new Error("বিবরণ লিখুন");
    return { id: data.id, description };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    // Description only — amount/kind/user are the ledger and never edit.
    const { error } = await supabaseAdmin
      .from("wallet_transactions")
      .update({ description: data.description })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const voidWalletTx = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; reason: string }) => {
    const reason = (data.reason ?? "").trim().slice(0, 200);
    if (!reason) throw new Error("বাতিলের কারণ লিখুন");
    return { id: data.id, reason };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.rpc("admin_void_wallet_tx" as never, {
      _tx_id: data.id,
      _reason: data.reason,
    } as never);
    if (error) throw rpcError(error, "লেনদেন বাতিল করা যায়নি, আবার চেষ্টা করুন");
    await auditLog(context, "লেনদেন void", "wallet_transaction", data.id ?? "");
    return { ok: true };
  });

const withdrawalInput = (data: { amount: number; method: string; accountNumber: string }) => {
  const amount = Math.round(Number(data.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000)
    throw new Error("সঠিক পরিমাণ দিন");
  if (!["bkash", "nagad", "rocket"].includes(data.method))
    throw new Error("পেমেন্ট মাধ্যম নির্বাচন করুন");
  const accountNumber = (data.accountNumber ?? "").trim();
  if (!/^01[3-9][0-9]{8}$/.test(accountNumber)) throw new Error("সঠিক অ্যাকাউন্ট নম্বর দিন");
  return { amount, method: data.method, accountNumber };
};

export const createWithdrawalAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { userId: string; amount: number; method: string; accountNumber: string }) => {
    if (!data.userId) throw new Error("ইউজার বেছে নিন");
    return { userId: data.userId, ...withdrawalInput(data) };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.rpc("admin_create_withdrawal" as never, {
      _user_id: data.userId,
      _amount: data.amount,
      _method: data.method,
      _account_number: data.accountNumber,
    } as never);
    if (error) throw rpcError(error, "উত্তোলন তৈরি করা যায়নি, আবার চেষ্টা করুন");
    return { ok: true };
  });

export const updateWithdrawalAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; amount: number; method: string; accountNumber: string }) => ({
    id: data.id,
    ...withdrawalInput(data),
  }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.rpc("admin_update_withdrawal" as never, {
      _withdrawal_id: data.id,
      _amount: data.amount,
      _method: data.method,
      _account_number: data.accountNumber,
    } as never);
    if (error) throw rpcError(error, "উত্তোলন edit করা যায়নি, আবার চেষ্টা করুন");
    return { ok: true };
  });

export const deleteWithdrawalAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.rpc("admin_delete_withdrawal" as never, {
      _withdrawal_id: data.id,
    } as never);
    if (error) throw rpcError(error, "উত্তোলন মোছা যায়নি, আবার চেষ্টা করুন");
    return { ok: true };
  });

export const updateNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; title: string; body: string; link: string }) => {
    const title = (data.title ?? "").trim().slice(0, 120);
    const body = (data.body ?? "").trim().slice(0, 500);
    const link = (data.link ?? "").trim().slice(0, 300);
    if (!title) throw new Error("শিরোনাম লিখুন");
    if (!body) throw new Error("বার্তা লিখুন");
    if (link && !link.startsWith("/"))
      throw new Error("লিংক সাইটের নিজের পথ হতে হবে (যেমন /dashboard)");
    return { id: data.id, title, body, link };
  })
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin
      .from("notifications")
      .update({ title: data.title, body: data.body, link: data.link })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("notifications").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveReviewAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      id?: string;
      userId?: string;
      productId?: string;
      reviewerName: string;
      rating: number;
      comment: string;
    }) => {
      const rating = Math.floor(Number(data.rating));
      if (!Number.isFinite(rating) || rating < 1 || rating > 5)
        throw new Error("রেটিং ১-৫ এর মধ্যে দিন");
      return {
        id: data.id ?? "",
        userId: data.userId ?? "",
        productId: data.productId ?? "",
        reviewerName: (data.reviewerName ?? "").trim().slice(0, 100),
        rating,
        comment: (data.comment ?? "").trim().slice(0, 1000),
      };
    },
  )
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    if (data.id) {
      const { error } = await supabaseAdmin
        .from("product_reviews")
        .update({
          reviewer_name: data.reviewerName,
          rating: data.rating,
          comment: data.comment,
          updated_at: new Date().toISOString(),
        })
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    if (!data.userId || !data.productId) throw new Error("ইউজার ও পণ্য বেছে নিন");
    const { error } = await supabaseAdmin.from("product_reviews").insert({
      user_id: data.userId,
      product_id: data.productId,
      reviewer_name: data.reviewerName,
      rating: data.rating,
      comment: data.comment,
    });
    if (error) {
      if (/duplicate|unique/i.test(error.message))
        throw new Error("এই ইউজার এই পণ্যে আগেই রিভিউ দিয়েছেন — তালিকা থেকে সেটি edit করুন");
      throw new Error(error.message);
    }
    return { ok: true };
  });

export const deleteReviewAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { error } = await supabaseAdmin.from("product_reviews").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Owner's 340 rule as the reset target (100/80/50/20/20/20/20/30, buyer
// cashback 0, every package order pays, delivery 60/120).
const COMMISSION_DEFAULTS: Record<string, number> = {
  self_cashback: 0,
  level1_percent: 10,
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
  withdrawal_min: 100,
  delivery_charge_dhaka: 60,
  delivery_charge_outside: 120,
  free_delivery_min: 0,
  commission_min_paid: 340,
};

export const resetCommissionSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const now = new Date().toISOString();
    const rows = Object.entries(COMMISSION_DEFAULTS).map(([key, value]) => ({
      key,
      value,
      updated_at: now,
    }));
    const { error } = await context.supabase.from("commission_settings").upsert(rows);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Mirrors SITE_SETTING_DEFAULTS in shop.functions.ts (kept in sync by hand;
// both are the owner's current defaults: splash/hero off, light theme).
const SITE_SETTING_DEFAULTS_ADMIN: Record<string, string> = {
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

export const resetSiteSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const rows = Object.entries(SITE_SETTING_DEFAULTS_ADMIN).map(([key, value]) => ({
      key,
      value,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabaseAdmin.from("site_settings").upsert(rows, { onConflict: "key" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Courier / COD reconciliation (owner decision 2027-01-01 step 5).
// Staff may record courier name, tracking id and what the courier
// collected from the customer. Marking money actually received back
// from the courier is admin-only (it is the owner's cash).
export const updateOrderCourier = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: {
      orderId: string;
      courierName: string;
      courierTracking: string;
      codCollected: number | null;
      codReceived: number | null;
      codNote: string;
    }) => {
      const amount = (v: number | null) => {
        if (v === null || v === undefined || (v as unknown) === "") return null;
        const n = Math.round(Number(v) * 100) / 100;
        if (!Number.isFinite(n) || n < 0 || n > 10000000) throw new Error("সঠিক টাকার পরিমাণ দিন");
        return n;
      };
      return {
        orderId: data.orderId,
        courierName: (data.courierName ?? "").trim().slice(0, 100),
        courierTracking: (data.courierTracking ?? "").trim().slice(0, 100),
        codCollected: amount(data.codCollected),
        codReceived: amount(data.codReceived),
        codNote: (data.codNote ?? "").trim().slice(0, 300),
      };
    },
  )
  .handler(async ({ data, context }) => {
    const actor = await assertStaffOrAdmin(context.supabase, context.userId);
    const supabaseAdmin = await adminClient();
    const { data: order } = await supabaseAdmin
      .from("orders").select("id, status, total, cod_received").eq("id", data.orderId).maybeSingle();
    if (!order) throw new Error("অর্ডার পাওয়া যায়নি");
    if (actor === "staff" && data.codReceived !== null && Number(order.cod_received ?? -1) !== data.codReceived)
      throw new Error("Courier থেকে টাকা পাওয়ার হিসাব শুধু Admin বসাতে পারবেন");
    const { error } = await supabaseAdmin
      .from("orders")
      .update({
        courier_name: data.courierName,
        courier_tracking: data.courierTracking,
        cod_collected: data.codCollected,
        cod_received: actor === "staff" ? order.cod_received : data.codReceived,
        cod_received_at:
          actor !== "staff" && data.codReceived !== null ? new Date().toISOString() : undefined,
        cod_note: data.codNote,
        updated_at: new Date().toISOString(),
      } as never)
      .eq("id", data.orderId);
    if (error) throw rpcError(error, "Courier তথ্য সংরক্ষণ করা যায়নি (migration চালানো হয়েছে তো?)");
    await auditLog(
      context, "Courier/COD তথ্য বদল", "order", data.orderId,
      `${data.courierName} ${data.courierTracking} collected=${data.codCollected ?? "-"} received=${data.codReceived ?? "-"}`,
    );
    return { ok: true };
  });
