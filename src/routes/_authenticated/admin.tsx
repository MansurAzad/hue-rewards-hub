import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  BarChart,
  Bar,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import { Header, Footer } from "@/components/Header";
import {
  getAdminData,
  getCommissionSettings,
  updateCommissionSettings,
  updateOrderStatus,
  getAdminOrderDetail,
  saveProduct,
  deleteProduct,
  adjustStock,
  saveCoupon,
  deleteCoupon,
  processWithdrawal,
  adjustWallet,
  setUserActive,
  setUserRole,
  sendNotification,
} from "@/lib/admin.functions";
import {
  taka,
  dateBn,
  dateTimeBn,
  ORDER_STATUS_BN,
  ORDER_STATUSES,
  statusTone,
  downloadCsv,
} from "@/lib/format";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "অ্যাডমিন প্যানেল — Cartiva Mart" },
      { name: "description", content: "পণ্য, অর্ডার, কুপন, ইউজার, উত্তোলন ও রিপোর্ট ব্যবস্থাপনা।" },
      { property: "og:title", content: "অ্যাডমিন প্যানেল — Cartiva Mart" },
      { property: "og:description", content: "সম্পূর্ণ ব্যবসা ব্যবস্থাপনা এক জায়গায়।" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminPanel,
});

const TABS = [
  ["overview", "ওভারভিউ"],
  ["orders", "অর্ডার"],
  ["products", "পণ্য"],
  ["stock", "স্টক"],
  ["coupons", "কুপন"],
  ["users", "ইউজার"],
  ["withdrawals", "উত্তোলন"],
  ["reports", "রিপোর্ট"],
  ["notify", "নোটিফিকেশন"],
  ["rules", "রেফারেল নিয়ম"],
] as const;

type TabKey = (typeof TABS)[number][0];

const RULE_FIELDS: { key: string; label: string; hint?: string }[] = [
  { key: "self_cashback", label: "নিজের কেনাকাটার ক্যাশব্যাক (৳)" },
  { key: "level1_fixed", label: "লেভেল ১ fixed কমিশন (৳, ০ = % প্রযোজ্য)" },
  { key: "level1_percent", label: "লেভেল ১ কমিশন (%)" },
  { key: "level2_fixed", label: "লেভেল ২ (৳)" },
  { key: "level3_fixed", label: "লেভেল ৩ (৳)" },
  { key: "level4_fixed", label: "লেভেল ৪ (৳)" },
  { key: "level5_fixed", label: "লেভেল ৫ (৳)" },
  { key: "level6_fixed", label: "লেভেল ৬ (৳)" },
  { key: "level7_fixed", label: "লেভেল ৭ (৳)" },
  { key: "level8_fixed", label: "লেভেল ৮ (৳)" },
  { key: "max_levels", label: "সর্বোচ্চ লেভেল (১–৮)" },
  { key: "commission_every_order", label: "প্রতি অর্ডারে কমিশন (১ = হ্যাঁ, ০ = শুধু প্রথম অর্ডারে)" },
  { key: "withdrawal_min", label: "সর্বনিম্ন উত্তোলন (৳)" },
  { key: "delivery_charge_dhaka", label: "ডেলিভারি চার্জ — ঢাকা (৳)" },
  { key: "delivery_charge_outside", label: "ডেলিভারি চার্জ — ঢাকার বাইরে (৳)" },
  { key: "free_delivery_min", label: "ফ্রি ডেলিভারি সর্বনিম্ন অর্ডার (৳, ০ = বন্ধ)" },
];

function AdminPanel() {
  const [tab, setTab] = useState<TabKey>("overview");
  const fetchAdmin = useServerFn(getAdminData);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["admin"],
    queryFn: () => fetchAdmin(),
    retry: 1,
  });

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-7xl space-y-5 px-5 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="-skew-x-3 font-display text-3xl uppercase text-foreground">
            অ্যাডমিন <span className="text-brand">/</span> প্যানেল
          </h1>
          <Link to="/dashboard" className="font-display text-xs uppercase text-muted-foreground">
            ← আমার ড্যাশবোর্ড
          </Link>
        </div>

        <div className="flex flex-wrap gap-2">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`border px-4 py-2 font-display text-xs uppercase tracking-wide ${
                tab === key ? "border-brand bg-brand text-primary-foreground" : "border-line text-muted-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "rules" ? (
          <Rules />
        ) : error ? (
          <div className="panel-card space-y-3 p-8">
            <p className="text-destructive">ডেটা লোড করা যায়নি।</p>
            <p className="text-sm text-muted-foreground">
              {error.message === "Forbidden" ? "এই পেজ দেখার অনুমতি নেই।" : error.message}
            </p>
            <button
              onClick={() => refetch()}
              className="border border-line px-4 py-2 text-sm text-foreground"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        ) : isLoading || !data ? (
          <p className="text-muted-foreground">লোড হচ্ছে...</p>
        ) : (
          <>
            {tab === "overview" && <Overview data={data} />}
            {tab === "orders" && <Orders data={data} />}
            {tab === "products" && <Products data={data} />}
            {tab === "stock" && <Stock data={data} />}
            {tab === "coupons" && <Coupons data={data} />}
            {tab === "users" && <Users data={data} />}
            {tab === "withdrawals" && <Withdrawals data={data} />}
            {tab === "reports" && <Reports data={data} />}
            {tab === "notify" && <Notify data={data} />}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}

type AdminData = Awaited<ReturnType<typeof getAdminData>>;

function Card({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="panel-card p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 font-display text-2xl ${tone ?? "text-foreground"}`}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="panel-card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="font-display uppercase tracking-wide text-muted-foreground">{title}</p>
        {action}
      </div>
      {children}
    </section>
  );
}

function CsvButton({ rows, filename }: { rows: Record<string, unknown>[]; filename: string }) {
  return (
    <button
      onClick={() => downloadCsv(filename, rows)}
      disabled={rows.length === 0}
      className="border border-line px-3 py-1 text-[11px] uppercase text-muted-foreground disabled:opacity-40"
    >
      CSV ডাউনলোড
    </button>
  );
}

const inputCls =
  "w-full border border-line bg-ink px-3 py-2 text-sm text-foreground outline-none focus:border-brand";

/* ---------------- Overview ---------------- */

function Overview({ data }: { data: AdminData }) {
  const s = data.stats;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-4">
        <Card label="মোট বিক্রয় (ডেলিভারড)" value={taka(s.revenue)} tone="text-accent" />
        <Card label="গড় অর্ডার মূল্য" value={taka(s.aov)} />
        <Card label="চলমান অর্ডার" value={String(s.openOrders)} hint={`ডেলিভারড ${s.deliveredOrders}`} />
        <Card label="বাতিল অর্ডার" value={String(s.cancelledOrders)} tone="text-destructive" />
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <Card label="মোট ইউজার" value={String(s.totalUsers)} hint={`অ্যাক্টিভ ${s.activeUsers}`} />
        <Card label="কমিশন পরিশোধ" value={taka(s.commissionPaid)} />
        <Card label="ক্যাশব্যাক পরিশোধ" value={taka(s.cashbackPaid)} />
        <Card label="ওয়ালেট দায়" value={taka(s.walletLiability)} tone="text-brand" />
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <Card label="পেন্ডিং উত্তোলন" value={String(s.pendingWithdrawals)} />
        <Card label="মোট উত্তোলিত" value={taka(s.withdrawnTotal)} />
        <Card label="স্টক কম (≤৫)" value={String(s.lowStock)} tone="text-accent" />
        <Card label="স্টক শেষ" value={String(s.outOfStock)} tone="text-destructive" />
      </div>

      <Section title="শেষ ৩০ দিনের বিক্রয়">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.reports.byDay}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--line))" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip
                contentStyle={{ background: "hsl(var(--ink))", border: "1px solid hsl(var(--line))", fontSize: 12 }}
              />
              <Line type="monotone" dataKey="revenue" name="বিক্রয়" stroke="hsl(var(--brand))" strokeWidth={2} />
              <Line type="monotone" dataKey="orders" name="অর্ডার" stroke="hsl(var(--accent))" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Section>

      <Section title="সাম্প্রতিক অর্ডার">
        <Table
          head={["তারিখ", "ক্রেতা", "মোট", "স্ট্যাটাস"]}
          rows={data.orders.slice(0, 8).map((o) => [
            dateBn(o.created_at),
            o.customer_name,
            taka(o.total),
            <span className={statusTone(o.status)}>{ORDER_STATUS_BN[o.status] ?? o.status}</span>,
          ])}
        />
      </Section>
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">কোনো তথ্য নেই।</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left font-display text-[11px] uppercase text-muted-foreground">
            {head.map((h) => (
              <th key={h} className="whitespace-nowrap py-2 pr-3">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-muted-foreground">
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line/40">
              {r.map((c, j) => (
                <td key={j} className="py-2 pr-3 align-top">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------- Orders ---------------- */

function Orders({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const setStatus = useServerFn(updateOrderStatus);
  const fetchDetail = useServerFn(getAdminOrderDetail);
  const [q, setQ] = useState("");
  const [status, setStatusFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof getAdminOrderDetail>> | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [detailErr, setDetailErr] = useState("");
  const perPage = 20;

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return data.orders.filter((o) => {
      if (status !== "all" && o.status !== status) return false;
      if (!t) return true;
      return `${o.customer_name} ${o.phone} ${o.id}`.toLowerCase().includes(t);
    });
  }, [data.orders, q, status]);

  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const view = filtered.slice(page * perPage, page * perPage + perPage);

  async function loadDetail(id: string) {
    setDetail(null);
    setDetailErr("");
    try {
      setDetail(await fetchDetail({ data: { id } }));
    } catch (e2) {
      setDetailErr(e2 instanceof Error ? e2.message : "বিস্তারিত লোড করা যায়নি");
    }
  }

  async function openOrder(id: string) {
    if (openId === id) {
      setOpenId(null);
      setDetail(null);
      setDetailErr("");
      return;
    }
    setOpenId(id);
    await loadDetail(id);
  }

  return (
    <Section
      title={`অর্ডার (${filtered.length})`}
      action={
        <CsvButton
          filename="orders.csv"
          rows={filtered.map((o) => ({
            তারিখ: dateTimeBn(o.created_at),
            ক্রেতা: o.customer_name,
            মোবাইল: o.phone,
            ঠিকানা: o.address,
            পণ্যমূল্য: o.subtotal,
            ডেলিভারি: o.delivery_charge,
            ছাড়: o.discount,
            কুপন: o.coupon_code,
            মোট: o.total,
            স্ট্যাটাস: ORDER_STATUS_BN[o.status] ?? o.status,
          }))}
        />
      }
    >
      <div className="mb-3 grid gap-2 md:grid-cols-3">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
          placeholder="নাম / মোবাইল / অর্ডার আইডি"
          className={inputCls}
        />
        <select
          value={status}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(0);
          }}
          className={inputCls}
        >
          <option value="all">সব স্ট্যাটাস</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_BN[s]}
            </option>
          ))}
        </select>
      </div>

      {err && <p className="mb-2 text-sm text-destructive">{err}</p>}
      <div className="space-y-2">
        {view.length === 0 && <p className="text-sm text-muted-foreground">কোনো অর্ডার পাওয়া যায়নি।</p>}
        {view.map((o) => (
          <div key={o.id} className="border border-line bg-ink p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <p className="font-display text-foreground">
                  {o.customer_name} · {o.phone}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {dateTimeBn(o.created_at)} · #{o.id.slice(0, 8)} · {o.is_inside_dhaka ? "ঢাকা" : "ঢাকার বাইরে"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-display text-brand">{taka(o.total)}</span>
                <span className={`text-xs ${statusTone(o.status)}`}>{ORDER_STATUS_BN[o.status] ?? o.status}</span>
                <select
                  value={o.status}
                  disabled={busy === o.id}
                  onChange={async (e) => {
                    setBusy(o.id);
                    setErr("");
                    try {
                      await setStatus({ data: { orderId: o.id, status: e.target.value } });
                      await qc.invalidateQueries({ queryKey: ["admin"] });
                    } catch (e2) {
                      setErr(e2 instanceof Error ? e2.message : "স্ট্যাটাস বদলানো যায়নি");
                    } finally {
                      setBusy("");
                    }
                  }}
                  className="border border-line bg-ink px-2 py-1 text-xs text-foreground"
                >
                  {ORDER_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {ORDER_STATUS_BN[s]}
                    </option>
                  ))}
                </select>
                {(o.status === "delivered" || o.status === "cancelled") && (
                  <button
                    disabled={busy === o.id}
                    onClick={async () => {
                      setBusy(o.id);
                      setErr("");
                      try {
                        await setStatus({ data: { orderId: o.id, status: o.status } });
                        await qc.invalidateQueries({ queryKey: ["admin"] });
                      } catch (e2) {
                        setErr(e2 instanceof Error ? e2.message : "আবার চেষ্টা করা যায়নি");
                      } finally {
                        setBusy("");
                      }
                    }}
                    className="border border-line px-2 py-1 text-xs"
                    title={
                      o.status === "delivered"
                        ? "কমিশন বাকি থাকলে আবার দেওয়ার চেষ্টা (দুবার যাবে না)"
                        : "কমিশন/স্টক/কুপন ফেরত বাকি থাকলে মেরামত (দুবার হবে না)"
                    }
                  >
                    {o.status === "delivered" ? "কমিশন আবার চেষ্টা" : "মেরামত আবার চেষ্টা"}
                  </button>
                )}
                <button onClick={() => openOrder(o.id)} className="border border-line px-2 py-1 text-xs">
                  {openId === o.id ? "বন্ধ" : "বিস্তারিত"}
                </button>
              </div>
            </div>

            {openId === o.id && (
              <div className="mt-3 border-t border-line pt-3 text-sm">
                {detailErr ? (
                  <div className="space-y-2">
                    <p className="text-sm text-destructive">{detailErr}</p>
                    <button
                      onClick={() => loadDetail(o.id)}
                      className="border border-line px-3 py-1 text-xs"
                    >
                      আবার চেষ্টা করুন
                    </button>
                  </div>
                ) : !detail ? (
                  <p className="text-muted-foreground">লোড হচ্ছে...</p>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <p className="mb-1 font-display text-xs uppercase text-muted-foreground">পণ্য</p>
                      {detail.items.map((it) => (
                        <div key={it.id} className="flex justify-between text-muted-foreground">
                          <span>
                            {it.product_name} × {it.quantity}
                          </span>
                          <span className="text-foreground">{taka(it.unit_price * it.quantity)}</span>
                        </div>
                      ))}
                      <div className="mt-2 space-y-1 border-t border-line pt-2 text-xs">
                        <p>পণ্যমূল্য: {taka(detail.order.subtotal)}</p>
                        <p>ডেলিভারি: {taka(detail.order.delivery_charge)}</p>
                        <p>
                          ছাড়: {taka(detail.order.discount)}{" "}
                          {detail.order.coupon_code ? `(${detail.order.coupon_code})` : ""}
                        </p>
                        <p className="font-display text-brand">সর্বমোট: {taka(detail.order.total)}</p>
                      </div>
                      <button
                        onClick={() => window.print()}
                        className="mt-3 border border-line px-3 py-1 text-[11px] uppercase text-muted-foreground"
                      >
                        ইনভয়েস প্রিন্ট
                      </button>
                    </div>
                    <div>
                      <p className="mb-1 font-display text-xs uppercase text-muted-foreground">ডেলিভারি তথ্য</p>
                      <p className="text-muted-foreground">{detail.order.address}</p>
                      {detail.order.note && (
                        <p className="mt-1 text-xs text-muted-foreground">নোট: {detail.order.note}</p>
                      )}
                      {detail.order.cancel_reason && (
                        <p className="mt-1 text-xs text-destructive">বাতিলের কারণ: {detail.order.cancel_reason}</p>
                      )}
                      <p className="mb-1 mt-3 font-display text-xs uppercase text-muted-foreground">স্ট্যাটাস হিস্ট্রি</p>
                      {detail.history.length === 0 ? (
                        <p className="text-xs text-muted-foreground">কোনো রেকর্ড নেই।</p>
                      ) : (
                        detail.history.map((h) => (
                          <p key={h.id} className="text-xs">
                            <span className={statusTone(h.status)}>{ORDER_STATUS_BN[h.status] ?? h.status}</span>{" "}
                            <span className="text-muted-foreground">
                              — {dateTimeBn(h.created_at)} {h.note}
                            </span>
                          </p>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {pages > 1 && (
        <div className="mt-3 flex items-center gap-2 text-xs">
          <button
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
            className="border border-line px-3 py-1 disabled:opacity-40"
          >
            ← আগের
          </button>
          <span className="text-muted-foreground">
            {page + 1} / {pages}
          </span>
          <button
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
            className="border border-line px-3 py-1 disabled:opacity-40"
          >
            পরের →
          </button>
        </div>
      )}
    </Section>
  );
}

/* ---------------- Products ---------------- */

const emptyProduct = {
  id: "",
  name: "",
  description: "",
  category: "",
  price: "",
  compare_at_price: "",
  image_url: "",
  stock: "100",
  is_active: true,
  is_featured: false,
};

function Products({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const save = useServerFn(saveProduct);
  const remove = useServerFn(deleteProduct);
  const [form, setForm] = useState({ ...emptyProduct });
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");

  const list = data.products.filter((p) =>
    `${p.name} ${p.category}`.toLowerCase().includes(q.trim().toLowerCase()),
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await save({
        data: {
          ...(form.id ? { id: form.id } : {}),
          name: form.name,
          description: form.description,
          category: form.category,
          price: Number(form.price),
          compare_at_price: form.compare_at_price ? Number(form.compare_at_price) : null,
          image_url: form.image_url,
          stock: Number(form.stock),
          is_active: form.is_active,
          is_featured: form.is_featured,
        },
      });
      setForm({ ...emptyProduct });
      await qc.invalidateQueries({ queryKey: ["admin"] });
      await qc.invalidateQueries({ queryKey: ["products"] });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "সেভ করা যায়নি");
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <div className="lg:col-span-2">
        <Section title={form.id ? "পণ্য সম্পাদনা" : "নতুন পণ্য"}>
          <form onSubmit={submit} className="space-y-2">
            <input
              className={inputCls}
              placeholder="পণ্যের নাম"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <textarea
              className={inputCls}
              rows={2}
              placeholder="বিবরণ"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
            <input
              className={inputCls}
              placeholder="ক্যাটাগরি"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                className={inputCls}
                placeholder="দাম"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
              />
              <input
                className={inputCls}
                placeholder="আগের দাম"
                value={form.compare_at_price}
                onChange={(e) => setForm({ ...form, compare_at_price: e.target.value })}
              />
            </div>
            <input
              className={inputCls}
              placeholder="ছবির লিংক (/images/p1.jpg)"
              value={form.image_url}
              onChange={(e) => setForm({ ...form, image_url: e.target.value })}
            />
            <input
              className={inputCls}
              placeholder="স্টক"
              value={form.stock}
              onChange={(e) => setForm({ ...form, stock: e.target.value })}
            />
            <div className="flex gap-4 text-sm text-muted-foreground">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                />
                সক্রিয়
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.is_featured}
                  onChange={(e) => setForm({ ...form, is_featured: e.target.checked })}
                />
                ফিচার্ড
              </label>
            </div>
            {err && <p className="text-sm text-destructive">{err}</p>}
            <div className="flex gap-2">
              <button className="clip-diag bg-brand px-4 py-2 font-display text-sm font-bold text-primary-foreground">
                {form.id ? "আপডেট" : "যোগ করুন"}
              </button>
              {form.id && (
                <button
                  type="button"
                  onClick={() => setForm({ ...emptyProduct })}
                  className="border border-line px-4 py-2 text-sm text-muted-foreground"
                >
                  বাতিল
                </button>
              )}
            </div>
          </form>
        </Section>
      </div>

      <div className="lg:col-span-3">
        <Section
          title={`পণ্য তালিকা (${list.length})`}
          action={
            <CsvButton
              filename="products.csv"
              rows={list.map((p) => ({
                নাম: p.name,
                ক্যাটাগরি: p.category,
                দাম: p.price,
                স্টক: p.stock,
                সক্রিয়: p.is_active ? "হ্যাঁ" : "না",
              }))}
            />
          }
        >
          <input
            className={`${inputCls} mb-3`}
            placeholder="পণ্য খুঁজুন"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {err && <p className="mb-2 text-sm text-destructive">{err}</p>}
          <Table
            head={["পণ্য", "দাম", "স্টক", "স্ট্যাটাস", ""]}
            rows={list.map((p) => [
              <span className="text-foreground">
                {p.name}
                {p.is_featured ? " ★" : ""}
                <span className="block text-[11px] text-muted-foreground">{p.category}</span>
              </span>,
              taka(p.price),
              <span className={p.stock === 0 ? "text-destructive" : p.stock <= 5 ? "text-accent" : ""}>{p.stock}</span>,
              p.is_active ? "সক্রিয়" : "নিষ্ক্রিয়",
              <span className="flex gap-2">
                <button
                  onClick={() =>
                    setForm({
                      id: p.id,
                      name: p.name,
                      description: p.description,
                      category: p.category,
                      price: String(p.price),
                      compare_at_price: p.compare_at_price ? String(p.compare_at_price) : "",
                      image_url: p.image_url,
                      stock: String(p.stock),
                      is_active: p.is_active,
                      is_featured: p.is_featured,
                    })
                  }
                  className="text-xs text-brand"
                >
                  এডিট
                </button>
                <button
                  onClick={async () => {
                    setErr("");
                    try {
                      await remove({ data: { id: p.id } });
                      await qc.invalidateQueries({ queryKey: ["admin"] });
                      await qc.invalidateQueries({ queryKey: ["products"] });
                    } catch (e2) {
                      setErr(e2 instanceof Error ? e2.message : "পণ্য নিষ্ক্রিয় করা যায়নি");
                    }
                  }}
                  className="text-xs text-destructive"
                >
                  নিষ্ক্রিয়
                </button>
              </span>,
            ])}
          />
        </Section>
      </div>
    </div>
  );
}

/* ---------------- Stock ---------------- */

function Stock({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const adjust = useServerFn(adjustStock);
  const [values, setValues] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");

  const sorted = [...data.products].sort((a, b) => a.stock - b.stock);

  return (
    <Section
      title="স্টক ব্যবস্থাপনা"
      action={
        <CsvButton
          filename="stock.csv"
          rows={sorted.map((p) => ({ নাম: p.name, স্টক: p.stock }))}
        />
      }
    >
      {err && <p className="mb-2 text-sm text-destructive">{err}</p>}
      <Table
        head={["পণ্য", "বর্তমান স্টক", "নতুন স্টক", ""]}
        rows={sorted.map((p) => [
          <span className="text-foreground">{p.name}</span>,
          <span className={p.stock === 0 ? "text-destructive" : p.stock <= 5 ? "text-accent" : ""}>{p.stock}</span>,
          <input
            className="w-24 border border-line bg-ink px-2 py-1 text-sm text-foreground"
            placeholder="নতুন সংখ্যা"
            value={values[p.id] ?? ""}
            onChange={(e) => setValues({ ...values, [p.id]: e.target.value })}
          />,
          <button
            onClick={async () => {
              const raw = values[p.id];
              if (raw === undefined || raw === "") return;
              const stock = Number(raw);
              if (!Number.isFinite(stock) || stock < 0) return;
              setErr("");
              try {
                await adjust({ data: { id: p.id, stock } });
                setValues({ ...values, [p.id]: "" });
                await qc.invalidateQueries({ queryKey: ["admin"] });
                await qc.invalidateQueries({ queryKey: ["products"] });
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : "স্টক বদলানো যায়নি");
              }
            }}
            className="border border-line px-3 py-1 text-xs"
          >
            প্রয়োগ
          </button>,
        ])}
      />
    </Section>
  );
}

/* ---------------- Coupons ---------------- */

const emptyCoupon = {
  id: "",
  code: "",
  discount_type: "percent",
  value: "",
  min_order: "0",
  max_uses: "0",
  expires_at: "",
  is_active: true,
};

function Coupons({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const save = useServerFn(saveCoupon);
  const remove = useServerFn(deleteCoupon);
  const [form, setForm] = useState({ ...emptyCoupon });
  const [err, setErr] = useState("");

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <div className="lg:col-span-2">
        <Section title={form.id ? "কুপন সম্পাদনা" : "নতুন কুপন"}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setErr("");
              try {
                await save({
                  data: {
                    ...(form.id ? { id: form.id } : {}),
                    code: form.code,
                    discount_type: form.discount_type,
                    value: Number(form.value),
                    min_order: Number(form.min_order),
                    max_uses: Number(form.max_uses),
                    expires_at: form.expires_at || null,
                    is_active: form.is_active,
                  },
                });
                setForm({ ...emptyCoupon });
                await qc.invalidateQueries({ queryKey: ["admin"] });
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : "সেভ করা যায়নি");
              }
            }}
            className="space-y-2"
          >
            <input
              className={inputCls}
              placeholder="কোড (যেমন EID25)"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            />
            <select
              className={inputCls}
              value={form.discount_type}
              onChange={(e) => setForm({ ...form, discount_type: e.target.value })}
            >
              <option value="percent">শতকরা (%)</option>
              <option value="fixed">নির্দিষ্ট টাকা (৳)</option>
            </select>
            <input
              className={inputCls}
              placeholder="ছাড়ের পরিমাণ"
              value={form.value}
              onChange={(e) => setForm({ ...form, value: e.target.value })}
            />
            <input
              className={inputCls}
              placeholder="সর্বনিম্ন অর্ডার (৳)"
              value={form.min_order}
              onChange={(e) => setForm({ ...form, min_order: e.target.value })}
            />
            <input
              className={inputCls}
              placeholder="সর্বোচ্চ ব্যবহার (০ = সীমাহীন)"
              value={form.max_uses}
              onChange={(e) => setForm({ ...form, max_uses: e.target.value })}
            />
            <label className="block text-[11px] uppercase text-muted-foreground">মেয়াদ শেষ (ঐচ্ছিক)</label>
            <input
              type="date"
              className={inputCls}
              value={form.expires_at}
              onChange={(e) => setForm({ ...form, expires_at: e.target.value })}
            />
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              />
              সক্রিয়
            </label>
            {err && <p className="text-sm text-destructive">{err}</p>}
            <div className="flex gap-2">
              <button className="clip-diag bg-brand px-4 py-2 font-display text-sm font-bold text-primary-foreground">
                {form.id ? "আপডেট" : "কুপন তৈরি"}
              </button>
              {form.id && (
                <button
                  type="button"
                  onClick={() => setForm({ ...emptyCoupon })}
                  className="border border-line px-4 py-2 text-sm text-muted-foreground"
                >
                  বাতিল
                </button>
              )}
            </div>
          </form>
        </Section>
      </div>

      <div className="lg:col-span-3">
        <Section title={`কুপন (${data.coupons.length})`}>
          {err && <p className="mb-2 text-sm text-destructive">{err}</p>}
          <Table
            head={["কোড", "ছাড়", "সর্বনিম্ন", "ব্যবহার", "মেয়াদ", "স্ট্যাটাস", ""]}
            rows={data.coupons.map((c) => [
              <span className="font-display text-foreground">{c.code}</span>,
              c.discount_type === "percent" ? `${c.value}%` : taka(c.value),
              taka(c.min_order),
              `${c.used_count} / ${c.max_uses === 0 ? "∞" : c.max_uses}`,
              c.expires_at ? dateBn(c.expires_at) : "—",
              c.is_active ? <span className="text-accent">সক্রিয়</span> : "নিষ্ক্রিয়",
              <span className="flex gap-2">
                <button
                  onClick={() =>
                    setForm({
                      id: c.id,
                      code: c.code,
                      discount_type: c.discount_type,
                      value: String(c.value),
                      min_order: String(c.min_order),
                      max_uses: String(c.max_uses),
                      expires_at: c.expires_at ? c.expires_at.slice(0, 10) : "",
                      is_active: c.is_active,
                    })
                  }
                  className="text-xs text-brand"
                >
                  এডিট
                </button>
                <button
                  onClick={async () => {
                    setErr("");
                    try {
                      await remove({ data: { id: c.id } });
                      await qc.invalidateQueries({ queryKey: ["admin"] });
                    } catch (e2) {
                      setErr(e2 instanceof Error ? e2.message : "কুপন বন্ধ করা যায়নি");
                    }
                  }}
                  className="text-xs text-destructive"
                >
                  বন্ধ
                </button>
              </span>,
            ])}
          />
        </Section>
      </div>
    </div>
  );
}

/* ---------------- Users ---------------- */

function Users({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const wallet = useServerFn(adjustWallet);
  const setActive = useServerFn(setUserActive);
  const setRole = useServerFn(setUserRole);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const perPage = 20;

  const filtered = data.users.filter((u) =>
    `${u.full_name} ${u.phone} ${u.email} ${u.referral_code}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const view = filtered.slice(page * perPage, page * perPage + perPage);

  return (
    <Section
      title={`ইউজার (${filtered.length})`}
      action={
        <CsvButton
          filename="users.csv"
          rows={filtered.map((u) => ({
            নাম: u.full_name,
            মোবাইল: u.phone,
            ইমেইল: u.email,
            রেফারেল_কোড: u.referral_code,
            ব্যালেন্স: u.wallet_balance,
            অ্যাক্টিভ: u.is_active ? "হ্যাঁ" : "না",
            যোগদান: dateBn(u.created_at),
          }))}
        />
      }
    >
      <input
        className={`${inputCls} mb-3`}
        placeholder="নাম / মোবাইল / ইমেইল / রেফারেল কোড"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(0);
        }}
      />
      {err && <p className="mb-2 text-sm text-destructive">{err}</p>}
      <Table
        head={["ইউজার", "ব্যালেন্স", "স্ট্যাটাস", "ওয়ালেট সমন্বয়", "অ্যাকশন"]}
        rows={view.map((u) => [
          <span className="text-foreground">
            {u.full_name || "নামহীন"}
            {u.is_admin ? <span className="ml-1 text-[10px] text-accent">ADMIN</span> : null}
            <span className="block text-[11px] text-muted-foreground">
              {u.phone} · {u.referral_code}
            </span>
          </span>,
          taka(u.wallet_balance),
          u.is_active ? <span className="text-accent">অ্যাক্টিভ</span> : "ইনঅ্যাক্টিভ",
          <span className="flex gap-1">
            <input
              className="w-20 border border-line bg-ink px-2 py-1 text-sm text-foreground"
              placeholder="±৳"
              value={amounts[u.id] ?? ""}
              onChange={(e) => setAmounts({ ...amounts, [u.id]: e.target.value })}
            />
            <button
              onClick={async () => {
                const amt = Number(amounts[u.id]);
                if (!Number.isFinite(amt) || amt === 0) return;
                setErr("");
                try {
                  await wallet({ data: { userId: u.id, amount: amt, description: "অ্যাডমিন সমন্বয়" } });
                  setAmounts({ ...amounts, [u.id]: "" });
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "সমন্বয় করা যায়নি");
                }
              }}
              className="border border-line px-2 py-1 text-xs"
            >
              প্রয়োগ
            </button>
          </span>,
          <span className="flex flex-wrap gap-2">
            <button
              onClick={async () => {
                setErr("");
                try {
                  await setActive({ data: { userId: u.id, isActive: !u.is_active } });
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "স্ট্যাটাস বদলানো যায়নি");
                }
              }}
              className="text-xs text-brand"
            >
              {u.is_active ? "ইনঅ্যাক্টিভ" : "অ্যাক্টিভ"} করুন
            </button>
            <button
              onClick={async () => {
                setErr("");
                try {
                  await setRole({ data: { userId: u.id, makeAdmin: !u.is_admin } });
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "রোল বদলানো যায়নি");
                }
              }}
              className="text-xs text-accent"
            >
              {u.is_admin ? "অ্যাডমিন সরান" : "অ্যাডমিন করুন"}
            </button>
          </span>,
        ])}
      />
      {pages > 1 && (
        <div className="mt-3 flex items-center gap-2 text-xs">
          <button
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
            className="border border-line px-3 py-1 disabled:opacity-40"
          >
            ← আগের
          </button>
          <span className="text-muted-foreground">
            {page + 1} / {pages}
          </span>
          <button
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
            className="border border-line px-3 py-1 disabled:opacity-40"
          >
            পরের →
          </button>
        </div>
      )}
    </Section>
  );
}

/* ---------------- Withdrawals ---------------- */

function Withdrawals({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const process = useServerFn(processWithdrawal);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("pending");

  const list = data.withdrawals.filter((w) => filter === "all" || w.status === filter);
  const userName = (id: string) => data.users.find((u) => u.id === id)?.full_name || "—";

  return (
    <Section
      title={`উত্তোলন রিকোয়েস্ট (${list.length})`}
      action={
        <CsvButton
          filename="withdrawals.csv"
          rows={list.map((w) => ({
            তারিখ: dateTimeBn(w.created_at),
            ইউজার: userName(w.user_id),
            পরিমাণ: w.amount,
            মাধ্যম: w.method,
            অ্যাকাউন্ট: w.account_number,
            স্ট্যাটাস: ORDER_STATUS_BN[w.status] ?? w.status,
          }))}
        />
      }
    >
      <select className={`${inputCls} mb-3 md:w-56`} value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="pending">পেন্ডিং</option>
        <option value="approved">অনুমোদিত</option>
        <option value="rejected">বাতিল</option>
        <option value="all">সব</option>
      </select>
      {err && <p className="mb-2 text-sm text-destructive">{err}</p>}
      <Table
        head={["তারিখ", "ইউজার", "পরিমাণ", "মাধ্যম", "স্ট্যাটাস", ""]}
        rows={list.map((w) => [
          dateTimeBn(w.created_at),
          userName(w.user_id),
          <span className="font-display text-foreground">{taka(w.amount)}</span>,
          `${w.method} · ${w.account_number}`,
          <span className={statusTone(w.status)}>{ORDER_STATUS_BN[w.status] ?? w.status}</span>,
          w.status === "pending" ? (
            <span className="flex gap-2">
              <button
                onClick={async () => {
                  setErr("");
                  try {
                    await process({ data: { id: w.id, approve: true } });
                    await qc.invalidateQueries({ queryKey: ["admin"] });
                  } catch (e2) {
                    setErr(e2 instanceof Error ? e2.message : "প্রসেস করা যায়নি");
                  }
                }}
                className="text-xs text-accent"
              >
                অনুমোদন
              </button>
              <button
                onClick={async () => {
                  setErr("");
                  try {
                    await process({ data: { id: w.id, approve: false } });
                    await qc.invalidateQueries({ queryKey: ["admin"] });
                  } catch (e2) {
                    setErr(e2 instanceof Error ? e2.message : "প্রসেস করা যায়নি");
                  }
                }}
                className="text-xs text-destructive"
              >
                বাতিল
              </button>
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">{dateBn(w.processed_at)}</span>
          ),
        ])}
      />
    </Section>
  );
}

/* ---------------- Reports ---------------- */

function Reports({ data }: { data: AdminData }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const inRange = useMemo(() => {
    const f = from ? new Date(from).getTime() : 0;
    const t = to ? new Date(to).getTime() + 86400000 : Infinity;
    return data.orders.filter((o) => {
      const ts = new Date(o.created_at).getTime();
      return ts >= f && ts < t;
    });
  }, [data.orders, from, to]);

  const revenue = inRange.filter((o) => o.status === "delivered").reduce((s, o) => s + Number(o.total), 0);
  const delivery = inRange.reduce((s, o) => s + Number(o.delivery_charge), 0);
  const discount = inRange.reduce((s, o) => s + Number(o.discount), 0);

  const commissionByLevel = useMemo(() => {
    const map: Record<number, number> = {};
    for (const t of data.transactions) {
      if (t.kind !== "referral" || !t.level) continue;
      map[t.level] = (map[t.level] ?? 0) + Number(t.amount);
    }
    return Object.entries(map)
      .map(([level, amount]) => ({ level: `লেভেল ${level}`, amount }))
      .sort((a, b) => a.level.localeCompare(b.level));
  }, [data.transactions]);

  return (
    <div className="space-y-5">
      <Section
        title="তারিখভিত্তিক রিপোর্ট"
        action={
          <CsvButton
            filename="report-orders.csv"
            rows={inRange.map((o) => ({
              তারিখ: dateBn(o.created_at),
              ক্রেতা: o.customer_name,
              মোট: o.total,
              ডেলিভারি: o.delivery_charge,
              ছাড়: o.discount,
              স্ট্যাটাস: ORDER_STATUS_BN[o.status] ?? o.status,
            }))}
          />
        }
      >
        <div className="grid gap-2 md:grid-cols-3">
          <div>
            <label className="text-[11px] uppercase text-muted-foreground">শুরু</label>
            <input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label className="text-[11px] uppercase text-muted-foreground">শেষ</label>
            <input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-4">
          <Card label="অর্ডার সংখ্যা" value={String(inRange.length)} />
          <Card label="ডেলিভারড বিক্রয়" value={taka(revenue)} tone="text-accent" />
          <Card label="ডেলিভারি চার্জ" value={taka(delivery)} />
          <Card label="মোট ছাড়" value={taka(discount)} tone="text-destructive" />
        </div>
      </Section>

      <Section title="সর্বাধিক বিক্রিত পণ্য">
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.reports.topProducts}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--line))" />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip
                contentStyle={{ background: "hsl(var(--ink))", border: "1px solid hsl(var(--line))", fontSize: 12 }}
              />
              <Bar dataKey="quantity" name="বিক্রি" fill="hsl(var(--brand))" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Section>

      <Section
        title="লেভেল অনুযায়ী কমিশন"
        action={<CsvButton filename="commission-by-level.csv" rows={commissionByLevel} />}
      >
        {commissionByLevel.length === 0 ? (
          <p className="text-sm text-muted-foreground">এখনো কোনো কমিশন বিতরণ হয়নি।</p>
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={commissionByLevel}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--line))" />
                <XAxis dataKey="level" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip
                  contentStyle={{ background: "hsl(var(--ink))", border: "1px solid hsl(var(--line))", fontSize: 12 }}
                />
                <Bar dataKey="amount" name="কমিশন" fill="hsl(var(--accent))" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Section>

      <Section
        title="ওয়ালেট লেনদেন"
        action={
          <CsvButton
            filename="wallet-transactions.csv"
            rows={data.transactions.map((t) => ({
              তারিখ: dateTimeBn(t.created_at),
              ধরন: t.kind,
              লেভেল: t.level ?? "",
              পরিমাণ: t.amount,
              বিবরণ: t.description,
            }))}
          />
        }
      >
        <Table
          head={["তারিখ", "ধরন", "পরিমাণ", "বিবরণ"]}
          rows={data.transactions.slice(0, 25).map((t) => [
            dateBn(t.created_at),
            t.kind,
            <span className={Number(t.amount) < 0 ? "text-destructive" : "text-accent"}>{taka(t.amount)}</span>,
            t.description,
          ])}
        />
      </Section>

      <Section title={`রিভিউ (${data.reviews.length})`}>
        <Table
          head={["তারিখ", "রেটিং", "রিভিউয়ার", "মন্তব্য"]}
          rows={data.reviews.slice(0, 25).map((r) => [
            dateBn(r.created_at),
            `${r.rating} ★`,
            r.reviewer_name || "ক্রেতা",
            r.comment,
          ])}
        />
      </Section>
    </div>
  );
}

/* ---------------- Notify ---------------- */

function Notify({ data }: { data: AdminData }) {
  const send = useServerFn(sendNotification);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [userId, setUserId] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  return (
    <Section title="নোটিফিকেশন পাঠান">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg("");
          setErr("");
          try {
            const res = await send({ data: { title, body, ...(userId ? { userId } : {}) } });
            setMsg(`${res.sent} জনকে পাঠানো হয়েছে।`);
            setTitle("");
            setBody("");
          } catch (e2) {
            setErr(e2 instanceof Error ? e2.message : "পাঠানো যায়নি");
          }
        }}
        className="max-w-xl space-y-2"
      >
        <input className={inputCls} placeholder="শিরোনাম" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea
          className={inputCls}
          rows={3}
          placeholder="বার্তা"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <select className={inputCls} value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">সব ইউজার</option>
          {data.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name || "নামহীন"} · {u.phone}
            </option>
          ))}
        </select>
        {err && <p className="text-sm text-destructive">{err}</p>}
        {msg && <p className="text-sm text-accent">{msg}</p>}
        <button className="clip-diag bg-brand px-5 py-2 font-display text-sm font-bold text-primary-foreground">
          পাঠান
        </button>
      </form>
    </Section>
  );
}

/* ---------------- Rules ---------------- */

function Rules() {
  const qc = useQueryClient();
  const fetchSettings = useServerFn(getCommissionSettings);
  const update = useServerFn(updateCommissionSettings);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["commission-admin"],
    queryFn: () => fetchSettings(),
    retry: 1,
  });
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const values =
    form ??
    (data
      ? Object.fromEntries(RULE_FIELDS.map((f) => [f.key, String(data[f.key] ?? 0)]))
      : null);

  if (error)
    return (
      <div className="panel-card space-y-3 p-8">
        <p className="text-destructive">নিয়ম লোড করা যায়নি।</p>
        <p className="text-sm text-muted-foreground">
          {error.message === "Forbidden" ? "এই পেজ দেখার অনুমতি নেই।" : error.message}
        </p>
        <button onClick={() => refetch()} className="border border-line px-4 py-2 text-sm text-foreground">
          আবার চেষ্টা করুন
        </button>
      </div>
    );
  if (isLoading || !values) return <p className="text-muted-foreground">লোড হচ্ছে...</p>;

  return (
    <Section title="রেফারেল, ওয়ালেট ও ডেলিভারি নিয়ম">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setMsg("");
          setErr("");
          try {
            const res = await update({
              data: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])),
            });
            setMsg(
              "নিয়ম সংরক্ষণ হয়েছে। নতুন অর্ডারে এই হিসাব প্রযোজ্য হবে।" +
                (res.warning ? " " + res.warning : ""),
            );
            await qc.invalidateQueries({ queryKey: ["commission-admin"] });
            await qc.invalidateQueries({ queryKey: ["commission-settings"] });
          } catch (e2) {
            setErr(e2 instanceof Error ? e2.message : "সংরক্ষণ করা যায়নি");
          }
        }}
        className="space-y-4"
      >
        <div className="grid gap-3 md:grid-cols-3">
          {RULE_FIELDS.map((f) => (
            <div key={f.key}>
              <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">{f.label}</label>
              <input
                className={inputCls}
                value={values[f.key] ?? ""}
                onChange={(e) => setForm({ ...values, [f.key]: e.target.value })}
              />
            </div>
          ))}
        </div>
        {err && <p className="text-sm text-destructive">{err}</p>}
        {msg && <p className="text-sm text-accent">{msg}</p>}
        <button className="clip-diag bg-brand px-6 py-2.5 font-display font-bold text-primary-foreground">
          সংরক্ষণ করুন
        </button>
      </form>
    </Section>
  );
}
