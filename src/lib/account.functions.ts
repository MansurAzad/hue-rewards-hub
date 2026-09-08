import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type CartLine = { id: string; quantity: number };

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;

    const [{ data: profile }, { data: orders }, { data: txs }, { data: withdrawals }, { data: roles }, { data: settings }] =
      await Promise.all([
        supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
        supabase.from("orders").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
        supabase
          .from("wallet_transactions")
          .select("*")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(50),
        supabase.from("withdrawals").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
        supabase.from("user_roles").select("role").eq("user_id", userId),
        supabase.from("commission_settings").select("*"),
      ]);

    // Downline counts per level need to look past RLS, so use the trusted client
    // after the caller has already been authenticated above.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const levels: { level: number; members: number; earned: number }[] = [];
    let current: string[] = [userId];
    for (let lvl = 1; lvl <= 10; lvl++) {
      if (current.length === 0) {
        levels.push({ level: lvl, members: 0, earned: 0 });
        continue;
      }
      const { data: kids } = await supabaseAdmin.from("profiles").select("id").in("referred_by", current);
      const ids = (kids ?? []).map((k) => k.id);
      const earned = (txs ?? [])
        .filter((t) => t.level === lvl)
        .reduce((s, t) => s + Number(t.amount), 0);
      levels.push({ level: lvl, members: ids.length, earned });
      current = ids;
    }

    const { data: directs } = await supabaseAdmin
      .from("profiles")
      .select("full_name, referral_code, is_active, created_at")
      .eq("referred_by", userId)
      .order("created_at", { ascending: false })
      .limit(20);

    const settingsMap = (settings ?? []).reduce(
      (acc, row) => {
        acc[row.key] = Number(row.value);
        return acc;
      },
      {} as Record<string, number>,
    );

    return {
      profile,
      orders: orders ?? [],
      transactions: txs ?? [],
      withdrawals: withdrawals ?? [],
      levels,
      directs: directs ?? [],
      isAdmin: (roles ?? []).some((r) => r.role === "admin"),
      settings: settingsMap,
    };
  });

export const placeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { name: string; phone: string; address: string; items: CartLine[] }) => {
    const name = data.name.trim();
    const phone = data.phone.trim();
    const address = data.address.trim();
    if (name.length < 2 || name.length > 100) throw new Error("নাম সঠিকভাবে লিখুন");
    if (!/^01[3-9]\d{8}$/.test(phone)) throw new Error("সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)");
    if (address.length < 8 || address.length > 500) throw new Error("সম্পূর্ণ ঠিকানা লিখুন");
    if (!Array.isArray(data.items) || data.items.length === 0) throw new Error("কার্ট খালি");
    return { name, phone, address, items: data.items.slice(0, 50) };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const ids = data.items.map((i) => i.id);
    const { data: products, error: pErr } = await supabase
      .from("products")
      .select("id, name, price")
      .in("id", ids)
      .eq("is_active", true);
    if (pErr) throw new Error(pErr.message);
    if (!products || products.length === 0) throw new Error("পণ্য পাওয়া যায়নি");

    const lines = data.items
      .map((line) => {
        const p = products.find((x) => x.id === line.id);
        if (!p) return null;
        const qty = Math.max(1, Math.min(99, Math.floor(line.quantity)));
        return { product_id: p.id, product_name: p.name, unit_price: Number(p.price), quantity: qty };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const total = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);

    const { data: order, error: oErr } = await supabase
      .from("orders")
      .insert({
        user_id: userId,
        customer_name: data.name,
        phone: data.phone,
        address: data.address,
        total,
      })
      .select("id, total")
      .single();
    if (oErr) throw new Error(oErr.message);

    const { error: iErr } = await supabase
      .from("order_items")
      .insert(lines.map((l) => ({ ...l, order_id: order.id })));
    if (iErr) throw new Error(iErr.message);

    return { orderId: order.id, total: Number(order.total) };
  });

export const requestWithdrawal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { amount: number; method: string; account_number: string }) => {
    const amount = Number(data.amount);
    const account = data.account_number.trim();
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("সঠিক পরিমাণ দিন");
    if (!["bkash", "nagad", "rocket"].includes(data.method)) throw new Error("পেমেন্ট মাধ্যম নির্বাচন করুন");
    if (!/^01[3-9]\d{8}$/.test(account)) throw new Error("সঠিক অ্যাকাউন্ট নম্বর দিন");
    return { amount, method: data.method, account_number: account };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const [{ data: profile }, { data: settings }] = await Promise.all([
      supabase.from("profiles").select("wallet_balance").eq("id", userId).maybeSingle(),
      supabase.from("commission_settings").select("*"),
    ]);
    const settingsMap = (settings ?? []).reduce(
      (acc, row) => {
        acc[row.key] = Number(row.value);
        return acc;
      },
      {} as Record<string, number>,
    );
    const minWithdrawal = Number.isFinite(settingsMap["withdrawal_min"]) ? settingsMap["withdrawal_min"]! : 100;
    if (data.amount < minWithdrawal) throw new Error(`সর্বনিম্ন ${minWithdrawal} টাকা উত্তোলন করা যাবে`);

    const balance = Number(profile?.wallet_balance ?? 0);

    const { data: pending } = await supabase
      .from("withdrawals")
      .select("amount")
      .eq("user_id", userId)
      .eq("status", "pending");
    const held = (pending ?? []).reduce((s, w) => s + Number(w.amount), 0);

    if (data.amount > balance - held) throw new Error("পর্যাপ্ত ব্যালেন্স নেই");

    const { error } = await supabase.from("withdrawals").insert({ user_id: userId, ...data });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
