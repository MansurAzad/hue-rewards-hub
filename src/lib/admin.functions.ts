import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

async function assertAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

const SETTING_KEYS = [
  "self_cashback",
  "level1_percent",
  "level2_fixed",
  "level3_fixed",
  "level4_fixed",
  "level5_fixed",
  "level6_fixed",
  "level7_fixed",
  "level8_fixed",
  "max_levels",
  "withdrawal_min",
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
      out[key] = v;
    }
    if (out["self_cashback"]! < 0) throw new Error("ক্যাশব্যাক ০ বা বেশি হতে হবে");
    if (out["level1_percent"]! < 0 || out["level1_percent"]! > 100) throw new Error("লেভেল ১ শতকরা ০-১০০ এর মধ্যে হতে হবে");
    if (out["max_levels"]! < 1 || out["max_levels"]! > 10) throw new Error("সর্বোচ্চ ১০ লেভেল পর্যন্ত সমর্থিত");
    if (out["withdrawal_min"]! < 0) throw new Error("সর্বনিম্ন উত্তোলন ০ বা বেশি হতে হবে");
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
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: products }, { data: orders }, { data: profiles }, { data: withdrawals }, { data: txs }] =
      await Promise.all([
        supabaseAdmin.from("products").select("*").order("created_at", { ascending: false }),
        supabaseAdmin.from("orders").select("*").order("created_at", { ascending: false }).limit(200),
        supabaseAdmin.from("profiles").select("*").order("created_at", { ascending: false }).limit(500),
        supabaseAdmin.from("withdrawals").select("*").order("created_at", { ascending: false }).limit(200),
        supabaseAdmin
          .from("wallet_transactions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200),
      ]);

    const orderList = orders ?? [];
    const revenue = orderList
      .filter((o) => o.status === "delivered")
      .reduce((s, o) => s + Number(o.total), 0);

    return {
      products: products ?? [],
      orders: orderList,
      users: profiles ?? [],
      withdrawals: withdrawals ?? [],
      transactions: txs ?? [],
      stats: {
        revenue,
        openOrders: orderList.filter((o) => o.status === "pending" || o.status === "shipped").length,
        totalUsers: (profiles ?? []).length,
        activeUsers: (profiles ?? []).filter((p) => p.is_active).length,
        commissionPaid: (txs ?? []).filter((t) => Number(t.amount) > 0).reduce((s, t) => s + Number(t.amount), 0),
        pendingWithdrawals: (withdrawals ?? []).filter((w) => w.status === "pending").length,
      },
    };
  });

export const updateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { orderId: string; status: string }) => {
    if (!["pending", "shipped", "delivered", "cancelled"].includes(data.status)) throw new Error("Invalid status");
    return data;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin.from("orders").update({ status: data.status }).eq("id", data.orderId);
    if (error) throw new Error(error.message);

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
    }) => {
      if (!data.name.trim()) throw new Error("পণ্যের নাম দিন");
      if (!Number.isFinite(Number(data.price)) || Number(data.price) <= 0) throw new Error("সঠিক দাম দিন");
      return data;
    },
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const row = {
      name: data.name.trim(),
      description: data.description.trim(),
      category: data.category.trim(),
      price: Number(data.price),
      compare_at_price: data.compare_at_price ? Number(data.compare_at_price) : null,
      image_url: data.image_url.trim(),
      stock: Math.max(0, Math.floor(Number(data.stock) || 0)),
      is_active: data.is_active,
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
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("products").update({ is_active: false }).eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const processWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { id: string; approve: boolean }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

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
    return { ok: true };
  });
