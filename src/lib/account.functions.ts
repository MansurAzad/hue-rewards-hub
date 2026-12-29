import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type CartLine = { id: string; quantity: number };

async function settingsMap(supabase: SupabaseClient<Database>) {
  const { data } = await supabase.from("commission_settings").select("*");
  return (data ?? []).reduce(
    (acc, row) => {
      acc[row.key] = Number(row.value);
      return acc;
    },
    {} as Record<string, number>,
  );
}

function setting(map: Record<string, number>, key: string, fallback: number) {
  const v = map[key];
  return Number.isFinite(v) ? (v as number) : fallback;
}

function computeDelivery(map: Record<string, number>, subtotal: number, insideDhaka: boolean) {
  const freeMin = setting(map, "free_delivery_min", 0);
  if (freeMin > 0 && subtotal >= freeMin) return 0;
  return setting(map, insideDhaka ? "delivery_charge_dhaka" : "delivery_charge_outside", insideDhaka ? 60 : 120);
}

// Optimistic-lock stock change: only succeeds if stock is still the value we
// read, so concurrent orders cannot oversell. Returns false when stock is
// insufficient or the product is gone.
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
    ]);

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
        const earned = (txs ?? []).filter((t) => t.level === lvl).reduce((s, t) => s + Number(t.amount), 0);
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
          const earned = (txs ?? []).filter((t) => t.level === lvl).reduce((s, t) => s + Number(t.amount), 0);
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
        referralEarned: txList.filter((t) => t.kind === "referral").reduce((s, t) => s + Number(t.amount), 0),
        cashback: txList.filter((t) => t.kind === "purchase_cashback").reduce((s, t) => s + Number(t.amount), 0),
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
    if (order.status !== "pending") throw new Error("শুধু পেন্ডিং অর্ডার বাতিল করা যায়");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Conditional update: stock is restored only by the winning cancel.
    const { data: changed, error: cErr } = await supabaseAdmin
      .from("orders")
      .update({ status: "cancelled", cancel_reason: data.reason, updated_at: new Date().toISOString() })
      .eq("id", order.id)
      .eq("status", "pending")
      .select("id");
    if (cErr) throw new Error(cErr.message);
    if (!changed || changed.length === 0) throw new Error("শুধু পেন্ডিং অর্ডার বাতিল করা যায়");

    const { data: items } = await supabaseAdmin.from("order_items").select("product_id, quantity").eq("order_id", order.id);
    for (const it of items ?? []) {
      if (!it.product_id) continue;
      await changeStock(supabaseAdmin, it.product_id, it.quantity);
    }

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
    const { data: coupon, error } = await context.supabase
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
    }) => {
      const name = data.name.trim();
      const phone = data.phone.trim();
      const address = data.address.trim();
      if (name.length < 2 || name.length > 100) throw new Error("নাম সঠিকভাবে লিখুন");
      if (!/^01[3-9]\d{8}$/.test(phone)) throw new Error("সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)");
      if (address.length < 8 || address.length > 500) throw new Error("সম্পূর্ণ ঠিকানা লিখুন");
      if (!Array.isArray(data.items) || data.items.length === 0) throw new Error("কার্ট খালি");
      return {
        name,
        phone,
        address,
        items: data.items.slice(0, 50),
        note: (data.note ?? "").trim().slice(0, 500),
        coupon: (data.coupon ?? "").trim().toUpperCase().slice(0, 40),
        insideDhaka: data.insideDhaka !== false,
        saveAddress: data.saveAddress === true,
      };
    },
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Aggregate duplicate lines for the same product before any stock check,
    // so splitting one product across lines cannot oversell it.
    const qtyById = new Map<string, number>();
    for (const line of data.items) {
      const qty = Math.floor(Number(line.quantity));
      if (!line.id || !Number.isFinite(qty) || qty < 1) throw new Error("কার্টের পরিমাণ সঠিক নয়");
      qtyById.set(line.id, (qtyById.get(line.id) ?? 0) + qty);
    }
    const cartLines = [...qtyById.entries()].map(([id, quantity]) => ({ id, quantity }));
    const ids = cartLines.map((i) => i.id);
    const { data: products, error: pErr } = await supabase
      .from("products")
      .select("id, name, price, stock")
      .in("id", ids)
      .eq("is_active", true);
    if (pErr) throw new Error(pErr.message);
    if (!products || products.length === 0) throw new Error("পণ্য পাওয়া যায়নি");

    const lines = cartLines.map((line) => {
      const p = products.find((x) => x.id === line.id);
      if (!p) throw new Error("কার্টের কোনো পণ্য এখন আর পাওয়া যাচ্ছে না");
      const qty = Math.min(99, line.quantity);
      if (p.stock < qty) throw new Error(`"${p.name}" এর পর্যাপ্ত স্টক নেই (বাকি ${p.stock})`);
      return { product_id: p.id, product_name: p.name, unit_price: Number(p.price), quantity: qty };
    });
    if (lines.length === 0) throw new Error("পণ্য পাওয়া যায়নি");

    const subtotal = lines.reduce((s, l) => s + l.unit_price * l.quantity, 0);
    const map = await settingsMap(supabase);
    const delivery = computeDelivery(map, subtotal, data.insideDhaka);

    let discount = 0;
    let couponCode = "";
    if (data.coupon) {
      const { data: coupon } = await supabase.from("coupons").select("*").eq("code", data.coupon).maybeSingle();
      const valid =
        coupon &&
        coupon.is_active &&
        (!coupon.expires_at || new Date(coupon.expires_at) >= new Date()) &&
        (coupon.max_uses === 0 || coupon.used_count < coupon.max_uses) &&
        subtotal >= Number(coupon.min_order);
      if (!valid) throw new Error("কুপনটি ব্যবহার করা যাচ্ছে না");
      discount = Math.min(
        coupon.discount_type === "percent"
          ? Math.round(((subtotal * Number(coupon.value)) / 100) * 100) / 100
          : Number(coupon.value),
        subtotal,
      );
      couponCode = coupon.code;
    }

    const total = Math.max(0, subtotal + delivery - discount);

    // Orders are written with the server's privileged client: customers have no direct
    // write access to orders, so amounts used for rewards cannot be tampered with.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Reserve stock atomically (optimistic lock). If any line cannot be
    // reserved, everything already reserved is put back.
    const reserved: typeof lines = [];
    for (const l of lines) {
      const ok = await changeStock(supabaseAdmin, l.product_id, -l.quantity);
      if (!ok) {
        for (const r of reserved) await changeStock(supabaseAdmin, r.product_id, r.quantity);
        throw new Error(`"${l.product_name}" এর পর্যাপ্ত স্টক নেই`);
      }
      reserved.push(l);
    }
    const releaseStock = async () => {
      for (const r of reserved) await changeStock(supabaseAdmin, r.product_id, r.quantity);
    };

    const { data: order, error: oErr } = await supabaseAdmin
      .from("orders")
      .insert({
        user_id: userId,
        customer_name: data.name,
        phone: data.phone,
        address: data.address,
        subtotal,
        delivery_charge: delivery,
        discount,
        coupon_code: couponCode,
        note: data.note,
        is_inside_dhaka: data.insideDhaka,
        total,
      })
      .select("id, total")
      .single();
    if (oErr) {
      await releaseStock();
      throw new Error(oErr.message);
    }

    const { error: iErr } = await supabaseAdmin
      .from("order_items")
      .insert(lines.map((l) => ({ ...l, order_id: order.id })));
    if (iErr) {
      await supabaseAdmin.from("orders").delete().eq("id", order.id);
      await releaseStock();
      throw new Error(iErr.message);
    }

    if (couponCode) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data: c } = await supabaseAdmin.from("coupons").select("used_count").eq("code", couponCode).maybeSingle();
        if (!c) break;
        const { data: bumped } = await supabaseAdmin
          .from("coupons")
          .update({ used_count: c.used_count + 1 })
          .eq("code", couponCode)
          .eq("used_count", c.used_count)
          .select("code");
        if (bumped && bumped.length > 0) break;
      }
    }
    await supabaseAdmin.from("order_status_history").insert({
      order_id: order.id,
      status: "pending",
      note: "অর্ডার গ্রহণ করা হয়েছে",
      changed_by: userId,
    });
    await supabaseAdmin.from("notifications").insert({
      user_id: userId,
      title: "অর্ডার সফল হয়েছে",
      body: `আপনার অর্ডার (৳${total}) গ্রহণ করা হয়েছে। শীঘ্রই কনফার্ম করা হবে।`,
      link: `/orders/${order.id}`,
    });

    if (data.saveAddress) {
      await supabase.from("addresses").insert({
        user_id: userId,
        label: "ডেলিভারি",
        full_name: data.name,
        phone: data.phone,
        address: data.address,
        is_inside_dhaka: data.insideDhaka,
      });
    }

    return { orderId: order.id, total: Number(order.total), subtotal, delivery, discount };
  });

/* ------------------------------- withdrawals ------------------------------ */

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

    const [{ data: profile }, map] = await Promise.all([
      supabase.from("profiles").select("wallet_balance, is_active").eq("id", userId).maybeSingle(),
      settingsMap(supabase),
    ]);
    if (!profile?.is_active) throw new Error("অ্যাকাউন্ট অ্যাক্টিভ হওয়ার পর উত্তোলন করা যাবে");

    const minWithdrawal = setting(map, "withdrawal_min", 100);
    if (data.amount < minWithdrawal) throw new Error(`সর্বনিম্ন ${minWithdrawal} টাকা উত্তোলন করা যাবে`);

    const balance = Number(profile.wallet_balance ?? 0);
    const { data: pending } = await supabase
      .from("withdrawals")
      .select("amount")
      .eq("user_id", userId)
      .eq("status", "pending");
    const held = (pending ?? []).reduce((s, w) => s + Number(w.amount), 0);
    if (data.amount > balance - held) throw new Error("পর্যাপ্ত ব্যালেন্স নেই");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("withdrawals").insert({ user_id: userId, ...data });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/* -------------------------------- profile -------------------------------- */

export const updateProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { full_name: string; phone: string; avatar_url?: string }) => {
    const full_name = data.full_name.trim();
    const phone = data.phone.trim();
    if (full_name.length < 2 || full_name.length > 100) throw new Error("নাম সঠিকভাবে লিখুন");
    if (phone && !/^01[3-9]\d{8}$/.test(phone)) throw new Error("সঠিক মোবাইল নম্বর দিন");
    return { full_name, phone, avatar_url: (data.avatar_url ?? "").trim().slice(0, 500) };
  })
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("profiles").update(data).eq("id", context.userId);
    if (error) throw new Error(error.message);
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
      if (data.full_name.trim().length < 2) throw new Error("নাম লিখুন");
      if (!/^01[3-9]\d{8}$/.test(data.phone.trim())) throw new Error("সঠিক মোবাইল নম্বর দিন");
      if (data.address.trim().length < 8) throw new Error("সম্পূর্ণ ঠিকানা লিখুন");
      return data;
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

    const { error } = await supabase.from("product_reviews").upsert(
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
