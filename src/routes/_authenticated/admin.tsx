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
  hardDeleteProduct,
  setProductActive,
  duplicateProduct,
  setProductGroup,
  saveProductGroup,
  deleteProductGroup,
  adjustStock,
  saveCoupon,
  deleteCoupon,
  processWithdrawal,
  adjustWallet,
  setUserActive,
  setUserRole,
  createUserByAdmin,
  sendNotification,
  saveSiteSettings,
  getBackupData,
  getReconcileReport,
} from "@/lib/admin.functions";
import { getSiteSettings } from "@/lib/shop.functions";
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
  ["settings", "সেটিংস"],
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
  { key: "commission_every_order", label: "প্রতি package অর্ডারে কমিশন (১ = হ্যাঁ, ০ = শুধু প্রথম package অর্ডারে)" },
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
      <main className="mx-auto w-full max-w-7xl space-y-4 px-3 py-5 sm:space-y-5 sm:px-5 sm:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl uppercase text-foreground sm:text-3xl">
            অ্যাডমিন <span className="text-brand">/</span> প্যানেল
          </h1>
          <Link to="/dashboard" className="flex min-h-11 items-center font-display text-sm uppercase text-muted-foreground">
            ← আমার ড্যাশবোর্ড
          </Link>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`min-h-11 min-w-0 rounded-xl border px-1.5 py-2 font-display text-[13px] uppercase leading-tight sm:px-4 sm:text-sm ${
                tab === key ? "border-brand bg-brand text-primary-foreground" : "border-line text-muted-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "settings" ? (
          <SiteSettings />
        ) : tab === "rules" ? (
          <Rules />
        ) : error ? (
          <div className="panel-card space-y-3 p-5 sm:p-8">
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
    <div className="panel-card h-full min-w-0 p-3.5 sm:p-4">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className={`mt-1 break-words font-display text-xl tabular-nums leading-snug sm:text-2xl ${tone ?? "text-foreground"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="panel-card min-w-0 p-3.5 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <p className="min-w-0 break-words font-display uppercase text-muted-foreground">{title}</p>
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
      className="min-h-11 shrink-0 border border-line px-3 py-1 text-sm uppercase text-muted-foreground disabled:opacity-40"
    >
      CSV ডাউনলোড
    </button>
  );
}

const inputCls =
  "min-h-11 w-full min-w-0 rounded-lg border border-line bg-ink px-3 py-2 text-sm text-foreground outline-none focus:border-brand";

// Bangla confirmation before destructive / money actions, so a stray tap
// cannot deliver/cancel an order, pay a withdrawal or change a wallet.
function confirmBn(message: string) {
  return window.confirm(message);
}

function waLink(phone: string) {
  const d = phone.replace(/\D/g, "");
  const intl = d.startsWith("880") ? d : d.startsWith("0") ? "88" + d : d;
  return `https://wa.me/${intl}`;
}

/* ---------------- Overview ---------------- */

function Overview({ data }: { data: AdminData }) {
  const s = data.stats;
  const cut = [
    data.truncated.orders && "অর্ডার (৫০০)",
    data.truncated.users && "ইউজার (১০০০)",
    data.truncated.withdrawals && "উত্তোলন (৫০০)",
    data.truncated.transactions && "ওয়ালেট লেনদেন (১০০০)",
    data.truncated.items && "অর্ডার আইটেম (৩০০০)",
  ].filter(Boolean) as string[];
  return (
    <div className="space-y-5">
      {cut.length > 0 && (
        <p className="border border-accent px-4 py-3 text-sm text-accent">
          সতর্কতা: {cut.join(", ")} তালিকা সীমায় পৌঁছেছে — তালিকা/রিপোর্টে শুধু সাম্প্রতিক অংশ দেখাচ্ছে।
          {data.statsExact
            ? " উপরের মোট হিসাব সার্ভার থেকে পুরো ডেটাবেসে গণনা করা, তাই সেগুলো সঠিক।"
            : " মোট হিসাবও এই সীমার মধ্যে গণনা করা, তাই কম দেখাতে পারে।"}
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="মোট বিক্রয় (ডেলিভারড)" value={taka(s.revenue)} tone="text-accent" />
        <Card label="গড় অর্ডার মূল্য" value={taka(s.aov)} />
        <Card label="চলমান অর্ডার" value={String(s.openOrders)} hint={`ডেলিভারড ${s.deliveredOrders}`} />
        <Card label="বাতিল অর্ডার" value={String(s.cancelledOrders)} tone="text-destructive" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="মোট ইউজার" value={String(s.totalUsers)} hint={`অ্যাক্টিভ ${s.activeUsers}`} />
        <Card label="কমিশন পরিশোধ" value={taka(s.commissionPaid)} />
        <Card label="ক্যাশব্যাক পরিশোধ" value={taka(s.cashbackPaid)} />
        <Card label="ওয়ালেট দায়" value={taka(s.walletLiability)} tone="text-brand" />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="পেন্ডিং উত্তোলন" value={String(s.pendingWithdrawals)} />
        <Card label="মোট উত্তোলিত" value={taka(s.withdrawnTotal)} />
        <Card label="স্টক কম (≤৫)" value={String(s.lowStock)} tone="text-accent" />
        <Card label="স্টক শেষ" value={String(s.outOfStock)} tone="text-destructive" />
      </div>

      <Section title="শেষ ৩০ দিনের বিক্রয়">
        <div className="h-56 min-w-0 sm:h-64">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.reports.byDay}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip
                contentStyle={{ background: "var(--panel)", border: "1px solid var(--line)", color: "var(--foreground)", fontSize: 12 }}
              />
              <Line type="monotone" dataKey="revenue" name="বিক্রয়" stroke="var(--brand)" strokeWidth={2} />
              <Line type="monotone" dataKey="orders" name="অর্ডার" stroke="var(--accent)" strokeWidth={2} />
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
    <>
      {/* Mobile: every row is a card inside the screen — no sideways scroll */}
      <div className="space-y-2.5 md:hidden">
        {rows.map((r, i) => (
          <div key={i} className="min-w-0 rounded-2xl border border-line bg-ink p-3.5">
            <div className="min-w-0 break-words text-[15px] font-medium leading-snug text-foreground [&_button]:min-h-11 [&_input]:w-full [&_select]:w-full">
              {r[0]}
            </div>
            {r.length > 1 && (
              <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2.5 border-t border-line/50 pt-2.5">
                {r.slice(1).map((c, j) => {
                  const label = head[j + 1] ?? "";
                  const wide = label === "" || label === "অ্যাকশন" || label === "ওয়ালেট সমন্বয়" || label === "নতুন স্টক" || label === "বিবরণ" || label === "মন্তব্য" || label === "মাধ্যম";
                  return (
                    <div key={j} className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
                      {label && <dt className="text-[11px] uppercase text-muted-foreground">{label}</dt>}
                      <dd className="min-w-0 break-words text-sm text-muted-foreground [&_button]:min-h-11 [&_input]:w-full [&_select]:w-full [&_span]:max-w-full">
                        {c}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
          </div>
        ))}
      </div>
      {/* Larger screens: table */}
      <div className="table-scroll hidden md:block">
      <table className="w-full min-w-[36rem] text-sm">
        <thead>
          <tr className="border-b border-line text-left font-display text-xs uppercase text-muted-foreground">
            {head.map((h) => (
              <th key={h} className="whitespace-nowrap py-2 pr-3 first:pl-0">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="text-muted-foreground">
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line/40">
              {r.map((c, j) => (
                <td key={j} className="py-2.5 pr-3 align-top">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </>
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
      <div className="mb-3 grid gap-2 sm:grid-cols-2 md:grid-cols-3">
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
          <div key={o.id} className="min-w-0 rounded-2xl border border-line bg-ink p-3.5">
            <div className="flex flex-col gap-2.5 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div>
                <p className="font-display text-foreground">
                  {o.customer_name} ·{" "}
                  <a href={`tel:${o.phone}`} className="text-brand underline">
                    {o.phone}
                  </a>{" "}
                  ·{" "}
                  <a
                    href={waLink(o.phone)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent underline"
                  >
                    WhatsApp
                  </a>
                </p>
                <p className="text-xs text-muted-foreground">
                  {dateTimeBn(o.created_at)} · #{o.id.slice(0, 8)} · {o.is_inside_dhaka ? "ঢাকা" : "ঢাকার বাইরে"}
                </p>
              </div>
              <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
                <span className="font-display text-lg text-brand">{taka(o.total)}</span>
                <span className={`text-xs ${statusTone(o.status)}`}>{ORDER_STATUS_BN[o.status] ?? o.status}</span>
                <select
                  value={o.status}
                  disabled={busy === o.id}
                  onChange={async (e) => {
                    const next = e.target.value;
                    if (next === o.status) return;
                    if (
                      next === "delivered" &&
                      !confirmBn(
                        `${o.customer_name}-এর ${taka(o.total)} টাকার অর্ডার ডেলিভারি সম্পন্ন করবেন?\nডেলিভারি হলে রেফারেল কমিশন ওয়ালেটে যাবে।`,
                      )
                    ) {
                      e.target.value = o.status;
                      return;
                    }
                    if (
                      next === "cancelled" &&
                      !confirmBn(
                        `${o.customer_name}-এর ${taka(o.total)} টাকার অর্ডার বাতিল করবেন?\nকমিশন দেওয়া থাকলে ফেরত যাবে, স্টক ও কুপন ফেরত আসবে।`,
                      )
                    ) {
                      e.target.value = o.status;
                      return;
                    }
                    setBusy(o.id);
                    setErr("");
                    try {
                      await setStatus({ data: { orderId: o.id, status: next } });
                      await qc.invalidateQueries({ queryKey: ["admin"] });
                    } catch (e2) {
                      setErr(e2 instanceof Error ? e2.message : "স্ট্যাটাস বদলানো যায়নি");
                    } finally {
                      setBusy("");
                    }
                  }}
                  className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-ink px-2 py-1 text-sm text-foreground sm:flex-none"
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
                      if (
                        !confirmBn(
                          o.status === "delivered"
                            ? "কমিশন বাকি থাকলে আবার দেওয়ার চেষ্টা করবেন? (দুবার যাবে না)"
                            : "কমিশন/স্টক/কুপন ফেরত বাকি থাকলে মেরামত করবেন? (দুবার হবে না)",
                        )
                      )
                        return;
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
                    className="border border-line px-2 py-1 min-h-11 text-sm"
                    title={
                      o.status === "delivered"
                        ? "কমিশন বাকি থাকলে আবার দেওয়ার চেষ্টা (দুবার যাবে না)"
                        : "কমিশন/স্টক/কুপন ফেরত বাকি থাকলে মেরামত (দুবার হবে না)"
                    }
                  >
                    {o.status === "delivered" ? "কমিশন আবার চেষ্টা" : "মেরামত আবার চেষ্টা"}
                  </button>
                )}
                <button onClick={() => openOrder(o.id)} className="border border-line px-2 py-1 min-h-11 text-sm">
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
                      className="border border-line px-3 py-1 min-h-11 text-sm"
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
                        <div key={it.id} className="flex items-start justify-between gap-3 text-muted-foreground">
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
                        className="mt-3 border border-line px-3 py-1 min-h-11 text-sm uppercase text-muted-foreground"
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
            className="border border-line px-3 py-1 min-h-11 disabled:opacity-40"
          >
            ← আগের
          </button>
          <span className="text-muted-foreground">
            {page + 1} / {pages}
          </span>
          <button
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
            className="border border-line px-3 py-1 min-h-11 disabled:opacity-40"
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
  group_id: "",
  price: "",
  compare_at_price: "",
  image_url: "",
  image_urls: [] as string[],
  stock: "100",
  is_active: true,
  is_featured: false,
  commission_enabled: false,
  // Optimistic-lock token loaded with the product; undefined for a new one.
  version: undefined as number | undefined,
};

function Products({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const save = useServerFn(saveProduct);
  const hardRemove = useServerFn(hardDeleteProduct);
  const setActive = useServerFn(setProductActive);
  const duplicate = useServerFn(duplicateProduct);
  const moveGroup = useServerFn(setProductGroup);
  const saveGroup = useServerFn(saveProductGroup);
  const removeGroup = useServerFn(deleteProductGroup);
  const [form, setForm] = useState({ ...emptyProduct });
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [q, setQ] = useState("");
  const [groupFilter, setGroupFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [newGroupName, setNewGroupName] = useState("");
  const [groupEdits, setGroupEdits] = useState<Record<string, string>>({});

  const groups = data.productGroups ?? [];
  const groupCount = (gid: string) => data.products.filter((p) => p.group_id === gid).length;

  const list = data.products.filter((p) => {
    if (!`${p.name} ${p.category}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
    if (groupFilter === "none" && p.group_id) return false;
    if (groupFilter !== "all" && groupFilter !== "none" && p.group_id !== groupFilter) return false;
    if (statusFilter === "active" && !p.is_active) return false;
    if (statusFilter === "inactive" && p.is_active) return false;
    if (statusFilter === "featured" && !p.is_featured) return false;
    return true;
  });

  async function refresh() {
    await qc.invalidateQueries({ queryKey: ["admin"] });
    await qc.invalidateQueries({ queryKey: ["products"] });
  }

  async function runAction(key: string, fn: () => Promise<unknown>, okMsg: string) {
    if (busy) return;
    setBusy(key);
    setErr("");
    setMsg("");
    try {
      await fn();
      await refresh();
      setMsg(okMsg);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "কাজটি করা যায়নি");
    } finally {
      setBusy("");
    }
  }

  async function uploadImage(file: File) {
    if (!file.type.startsWith("image/")) {
      setErr("শুধু ছবির ফাইল (JPG/PNG/WebP) দেওয়া যাবে।");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErr("ছবি সর্বোচ্চ ৫ MB হতে পারবে।");
      return;
    }
    setBusy("upload");
    setErr("");
    setMsg("");
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const path = `products/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      const { error } = await supabase.storage
        .from("product-images")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error(error.message);
      const { data: pub } = supabase.storage.from("product-images").getPublicUrl(path);
      setForm((f) => ({ ...f, image_urls: [...f.image_urls, pub.publicUrl].slice(0, 10), image_url: f.image_urls[0] ?? pub.publicUrl }));
      setMsg("ছবি আপলোড হয়েছে। এখন পণ্যটি সেভ করুন।");
    } catch (e2) {
      setErr(
        "ছবি আপলোড করা যায়নি: " +
          (e2 instanceof Error ? e2.message : "আবার চেষ্টা করুন") +
          " (ছবির লিংক সরাসরি বসিয়েও সেভ করা যাবে।)",
      );
    } finally {
      setBusy("");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErr("");
    setMsg("");
    setBusy("save");
    try {
      await save({
        data: {
          ...(form.id ? { id: form.id } : {}),
          name: form.name,
          description: form.description,
          category: form.group_id ? "" : form.category,
          group_id: form.group_id || null,
          price: Number(form.price),
          compare_at_price: form.compare_at_price ? Number(form.compare_at_price) : null,
          image_url: form.image_urls[0] ?? form.image_url,
          image_urls: form.image_urls,
          stock: Number(form.stock),
          is_active: form.is_active,
          is_featured: form.is_featured,
          commission_enabled: form.commission_enabled,
          ...(form.id && form.version !== undefined ? { version: form.version } : {}),
        },
      });
      const wasEdit = !!form.id;
      setForm({ ...emptyProduct });
      await qc.invalidateQueries({ queryKey: ["admin"] });
      await qc.invalidateQueries({ queryKey: ["products"] });
      setMsg(wasEdit ? "পণ্য আপডেট সফল হয়েছে।" : "নতুন পণ্য যোগ সফল হয়েছে।");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "সেভ করা যায়নি");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5">
      <Section title={`পণ্যের গ্রুপ (${groups.length})`}>
        <p className="mb-3 text-sm text-muted-foreground">
          গ্রুপ দিয়ে পণ্য সাজান। দোকানের পেজে গ্রুপ অনুযায়ী ফিল্টার দেখাবে। গ্রুপের নাম বদলালে
          ওই গ্রুপের সব পণ্যে নতুন নাম বসবে। গ্রুপ মুছলে পণ্য থাকবে, শুধু গ্রুপ থেকে বের হয়ে যাবে।
        </p>
        <div className="mb-3 flex flex-col gap-2 sm:flex-row">
          <input
            className={inputCls}
            placeholder="নতুন গ্রুপের নাম"
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
          />
          <button
            disabled={!!busy || !newGroupName.trim()}
            onClick={() =>
              void runAction(
                "group-add",
                async () => {
                  await saveGroup({ data: { name: newGroupName.trim() } });
                  setNewGroupName("");
                },
                "নতুন গ্রুপ যোগ হয়েছে।",
              )
            }
            className="min-h-11 shrink-0 bg-brand px-4 py-2 font-display text-sm font-bold text-primary-foreground disabled:opacity-40"
          >
            গ্রুপ যোগ করুন
          </button>
        </div>
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">এখনো কোনো গ্রুপ নেই। উপরে নাম লিখে প্রথম গ্রুপ বানান।</p>
        ) : (
          <div className="space-y-2">
            {groups.map((g) => (
              <div key={g.id} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-line/60 bg-ink p-3 sm:flex-row sm:items-center">
                <input
                  className={inputCls}
                  value={groupEdits[g.id] ?? g.name}
                  onChange={(e) => setGroupEdits({ ...groupEdits, [g.id]: e.target.value })}
                  aria-label="গ্রুপের নাম"
                />
                <span className="shrink-0 text-xs text-muted-foreground">{groupCount(g.id)}টি পণ্য</span>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                  <button
                    disabled={!!busy || (groupEdits[g.id] ?? g.name).trim() === g.name}
                    onClick={() =>
                      void runAction(
                        `group-${g.id}`,
                        () => saveGroup({ data: { id: g.id, name: (groupEdits[g.id] ?? g.name).trim() } }),
                        "গ্রুপের নাম বদলানো হয়েছে।",
                      )
                    }
                    className="min-h-11 border border-line px-3 py-2 text-xs text-foreground disabled:opacity-40"
                  >
                    নাম বদলান
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      if (
                        !confirmBn(
                          `"${g.name}" গ্রুপটি মুছবেন? এর ${groupCount(g.id)}টি পণ্য থাকবে, শুধু গ্রুপ থেকে বের হয়ে যাবে।`,
                        )
                      )
                        return;
                      void runAction(`group-del-${g.id}`, () => removeGroup({ data: { id: g.id } }), "গ্রুপ মোছা হয়েছে।");
                    }}
                    className="min-h-11 border border-line px-3 py-2 text-xs text-destructive disabled:opacity-40"
                  >
                    গ্রুপ মুছুন
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
        {msg && <p className="mt-2 text-sm text-accent">{msg}</p>}
      </Section>

      <div className="grid gap-5 lg:grid-cols-5">
      <div className="lg:col-span-2" id="product-form">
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
            <label className="block text-xs uppercase text-muted-foreground">গ্রুপ</label>
            <select
              className={inputCls}
              value={form.group_id}
              onChange={(e) => setForm({ ...form, group_id: e.target.value })}
            >
              <option value="">কোনো গ্রুপ নয় / নতুন গ্রুপ লিখুন</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            {!form.group_id && (
              <input
                className={inputCls}
                placeholder="নতুন গ্রুপের নাম (যেমন: Package, সাবান, তেল)"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
            <label className="block text-xs uppercase text-muted-foreground">
              পণ্যের ছবি (সর্বোচ্চ ১০টি, প্রথমটি প্রধান ছবি)
            </label>
            {form.image_urls.length > 0 && (
              <div className="space-y-2">
                {form.image_urls.map((src, i) => (
                  <div key={`${src}-${i}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-line/60 p-2">
                    <img src={src} alt={`ছবি ${i + 1}`} className="h-14 w-14 shrink-0 rounded-lg bg-white object-contain sm:h-16 sm:w-16" />
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                      {i === 0 ? "প্রধান ছবি" : `ছবি ${i + 1}`}
                    </span>
                    <button type="button" disabled={i === 0} aria-label="আগে নিন"
                      onClick={() => setForm((f) => { const arr=[...f.image_urls]; [arr[i-1],arr[i]]=[arr[i]!,arr[i-1]!]; return {...f, image_urls: arr, image_url: arr[0] ?? ""}; })}
                      className="min-h-11 min-w-11 border border-line px-2 text-sm disabled:opacity-40">↑</button>
                    <button type="button" disabled={i === form.image_urls.length - 1} aria-label="পরে নিন"
                      onClick={() => setForm((f) => { const arr=[...f.image_urls]; [arr[i+1],arr[i]]=[arr[i]!,arr[i+1]!]; return {...f, image_urls: arr, image_url: arr[0] ?? ""}; })}
                      className="min-h-11 min-w-11 border border-line px-2 text-sm disabled:opacity-40">↓</button>
                    <button type="button" aria-label="ছবি মুছুন"
                      onClick={() => setForm((f) => { const arr=f.image_urls.filter((_,j)=>j!==i); return {...f, image_urls: arr, image_url: arr[0] ?? ""}; })}
                      className="min-h-11 min-w-11 border border-line px-2 text-sm text-destructive">মুছুন</button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                className={inputCls}
                placeholder="ছবির লিংক যোগ করুন (https://...)"
                value={form.image_url}
                maxLength={1000}
                onChange={(e) => setForm({ ...form, image_url: e.target.value })}
              />
              <button type="button" disabled={!form.image_url.trim() || form.image_urls.length >= 10}
                onClick={() => setForm((f) => ({ ...f, image_urls: [...f.image_urls, f.image_url.trim()].slice(0,10), image_url: "" }))}
                className="min-h-11 w-full shrink-0 border border-line px-3 text-xs disabled:opacity-40 sm:w-auto">লিংক যোগ</button>
            </div>
            <label className="block text-xs uppercase text-muted-foreground">
              অথবা ছবি আপলোড করুন (একসঙ্গে একাধিক, প্রতিটি সর্বোচ্চ ৫ MB)
            </label>
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
              disabled={busy === "upload"}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                void (async () => { for (const f of files) await uploadImage(f); })();
                e.target.value = "";
              }}
              className="w-full border border-line bg-ink px-3 py-2 text-sm text-muted-foreground disabled:opacity-40"
            />
            {busy === "upload" && <p className="text-sm text-accent">ছবি আপলোড হচ্ছে, অপেক্ষা করুন...</p>}
            {form.image_urls.length === 0 && (
              <p className="text-xs text-muted-foreground">ছবি না দিলে দোকানে নিরপেক্ষ placeholder ছবি দেখাবে।</p>
            )}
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
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.commission_enabled}
                  onChange={(e) => setForm({ ...form, commission_enabled: e.target.checked })}
                />
                কমিশন হবে (package)
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              কমিশন শুধু এই চিহ্ন দেওয়া পণ্য (package) থাকা অর্ডারেই হবে। Single পণ্যে বন্ধ রাখুন।
            </p>
            {err && <p className="text-sm text-destructive">{err}</p>}
            {msg && <p className="text-sm text-accent">{msg}</p>}
            <div className="flex flex-wrap gap-2">
              <button
                disabled={!!busy}
                className="clip-diag min-h-11 flex-1 bg-brand px-4 py-2 font-display text-sm font-bold text-primary-foreground disabled:opacity-40 sm:flex-none"
              >
                {busy === "save" ? "সেভ হচ্ছে..." : form.id ? "আপডেট" : "যোগ করুন"}
              </button>
              {form.id && (
                <button
                  type="button"
                  onClick={() => setForm({ ...emptyProduct })}
                  className="min-h-11 flex-1 border border-line px-4 py-2 text-sm text-muted-foreground sm:flex-none"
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
                গ্রুপ: p.category,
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
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              className={inputCls}
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              aria-label="গ্রুপ অনুযায়ী দেখুন"
            >
              <option value="all">সব গ্রুপ</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({groupCount(g.id)})
                </option>
              ))}
              <option value="none">গ্রুপ ছাড়া</option>
            </select>
            <select
              className={inputCls}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="স্ট্যাটাস অনুযায়ী দেখুন"
            >
              <option value="all">সব স্ট্যাটাস</option>
              <option value="active">সক্রিয়</option>
              <option value="inactive">নিষ্ক্রিয়</option>
              <option value="featured">ফিচার্ড</option>
            </select>
          </div>
          {err && <p className="mb-2 text-sm text-destructive">{err}</p>}
          <Table
            head={["পণ্য", "দাম", "স্টক", "স্ট্যাটাস", ""]}
            rows={list.map((p) => [
              <span className="text-foreground">
                {p.name}
                {p.is_featured ? " ★" : ""}
                <span className="block text-xs text-muted-foreground">{p.commission_enabled ? "কমিশন: চালু (package)" : "কমিশন: বন্ধ (single)"}</span>
                <span className="block text-xs text-muted-foreground">{p.category || "গ্রুপ ছাড়া"}</span>
                <select
                  className="mt-1.5 min-h-11 w-full min-w-0 rounded-lg border border-line bg-ink px-2 py-2 text-sm text-foreground"
                  value={p.group_id ?? ""}
                  disabled={busy === `move-${p.id}`}
                  aria-label="পণ্যের গ্রুপ বদলান"
                  onChange={(e) =>
                    void runAction(
                      `move-${p.id}`,
                      () => moveGroup({ data: { id: p.id, group_id: e.target.value || null } }),
                      "পণ্যের গ্রুপ বদলানো হয়েছে।",
                    )
                  }
                >
                  <option value="">কোনো গ্রুপ নয়</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </span>,
              taka(p.price),
              <span className={p.stock === 0 ? "text-destructive" : p.stock <= 5 ? "text-accent" : ""}>{p.stock}</span>,
              p.is_active ? "সক্রিয়" : "নিষ্ক্রিয়",
              <span className="flex flex-wrap gap-1">
                <button
                  onClick={() => {
                    setMsg("");
                    setErr("");
                    setForm({
                      id: p.id,
                      name: p.name,
                      description: p.description,
                      category: p.group_id ? "" : p.category,
                      group_id: p.group_id ?? "",
                      price: String(p.price),
                      compare_at_price: p.compare_at_price ? String(p.compare_at_price) : "",
                      image_url: "",
                      image_urls: p.image_urls && p.image_urls.length > 0 ? [...p.image_urls] : p.image_url ? [p.image_url] : [],
                      stock: String(p.stock),
                      is_active: p.is_active,
                      is_featured: p.is_featured,
                      commission_enabled: p.commission_enabled ?? false,
                      version: p.version,
                    });
                    document
                      .getElementById("product-form")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className="min-h-11 px-2 py-2 text-xs text-brand"
                >
                  এডিট
                </button>
                <button
                  disabled={!!busy}
                  onClick={() =>
                    void runAction(`copy-${p.id}`, () => duplicate({ data: { id: p.id } }), "পণ্যের কপি তৈরি হয়েছে (নিষ্ক্রিয় অবস্থায়)। এডিট করে সক্রিয় করুন।")
                  }
                  className="min-h-11 px-2 py-2 text-xs text-muted-foreground disabled:opacity-40"
                >
                  কপি
                </button>
                <button
                  disabled={!!busy}
                  onClick={() => {
                    if (p.is_active && !confirmBn(`"${p.name}" পণ্যটি নিষ্ক্রিয় করবেন? দোকানে আর দেখাবে না।`)) return;
                    void runAction(
                      `active-${p.id}`,
                      () => setActive({ data: { id: p.id, is_active: !p.is_active } }),
                      p.is_active ? `"${p.name}" নিষ্ক্রিয় করা হয়েছে।` : `"${p.name}" সক্রিয় করা হয়েছে।`,
                    );
                  }}
                  className="min-h-11 px-2 py-2 text-xs text-accent disabled:opacity-40"
                >
                  {p.is_active ? "নিষ্ক্রিয়" : "সক্রিয় করুন"}
                </button>
                <button
                  disabled={!!busy}
                  onClick={() => {
                    if (
                      !confirmBn(
                        `"${p.name}" পণ্যটি পুরোপুরি মুছে ফেলবেন? এটি আর ফেরত আনা যাবে না। অর্ডারে ব্যবহৃত পণ্য মোছা যাবে না, সেক্ষেত্রে নিষ্ক্রিয় করুন।`,
                      )
                    )
                      return;
                    void runAction(`del-${p.id}`, () => hardRemove({ data: { id: p.id } }), `"${p.name}" মুছে ফেলা হয়েছে।`);
                  }}
                  className="min-h-11 px-2 py-2 text-xs text-destructive disabled:opacity-40"
                >
                  মুছুন
                </button>
              </span>,
            ])}
          />
        </Section>
      </div>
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
  const [busy, setBusy] = useState("");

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
            className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-ink px-2 py-1 text-sm text-foreground md:w-24"
            placeholder="নতুন সংখ্যা"
            value={values[p.id] ?? ""}
            onChange={(e) => setValues({ ...values, [p.id]: e.target.value })}
          />,
          <button
            disabled={busy === p.id}
            onClick={async () => {
              const raw = values[p.id];
              if (raw === undefined || raw === "") return;
              const stock = Number(raw);
              if (!Number.isFinite(stock) || stock < 0) return;
              if (stock === 0 && !confirmBn(`"${p.name}"-এর স্টক ০ করবেন? পণ্যটি স্টক-শেষ দেখাবে।`)) return;
              setBusy(p.id);
              setErr("");
              try {
                await adjust({ data: { id: p.id, stock, version: p.version } });
                setValues({ ...values, [p.id]: "" });
                await qc.invalidateQueries({ queryKey: ["admin"] });
                await qc.invalidateQueries({ queryKey: ["products"] });
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : "স্টক বদলানো যায়নি");
              } finally {
                setBusy("");
              }
            }}
            className="border border-line px-3 py-1 min-h-11 text-sm disabled:opacity-40"
          >
            {busy === p.id ? "অপেক্ষা..." : "প্রয়োগ"}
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
  const [busy, setBusy] = useState("");

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <div className="lg:col-span-2">
        <Section title={form.id ? "কুপন সম্পাদনা" : "নতুন কুপন"}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setErr("");
              setBusy("save");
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
              } finally {
                setBusy("");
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
            <label className="block text-xs uppercase text-muted-foreground">মেয়াদ শেষ (ঐচ্ছিক)</label>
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
            <div className="flex flex-wrap gap-2">
              <button
                disabled={!!busy}
                className="clip-diag min-h-11 flex-1 bg-brand px-4 py-2 font-display text-sm font-bold text-primary-foreground disabled:opacity-40 sm:flex-none"
              >
                {busy === "save" ? "সেভ হচ্ছে..." : form.id ? "আপডেট" : "কুপন তৈরি"}
              </button>
              {form.id && (
                <button
                  type="button"
                  onClick={() => setForm({ ...emptyCoupon })}
                  className="min-h-11 flex-1 border border-line px-4 py-2 text-sm text-muted-foreground sm:flex-none"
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
                  className="min-h-11 px-2 text-sm text-brand"
                >
                  এডিট
                </button>
                <button
                  disabled={busy === c.id}
                  onClick={async () => {
                    if (!confirmBn(`"${c.code}" কুপনটি বন্ধ করে মুছে ফেলবেন? ক্রেতারা আর এটি ব্যবহার করতে পারবেন না।`))
                      return;
                    setBusy(c.id);
                    setErr("");
                    try {
                      await remove({ data: { id: c.id } });
                      await qc.invalidateQueries({ queryKey: ["admin"] });
                    } catch (e2) {
                      setErr(e2 instanceof Error ? e2.message : "কুপন বন্ধ করা যায়নি");
                    } finally {
                      setBusy("");
                    }
                  }}
                  className="min-h-11 px-2 text-sm text-destructive disabled:opacity-40"
                >
                  {busy === c.id ? "অপেক্ষা..." : "বন্ধ"}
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
  const createUser = useServerFn(createUserByAdmin);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const perPage = 20;
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    fullName: "",
    email: "",
    password: "",
    phone: "",
    referrer: "",
    role: "user" as "user" | "admin",
    isActive: false,
  });
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [createOk, setCreateOk] = useState("");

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
      <button
        onClick={() => setShowCreate(!showCreate)}
        className="mb-3 min-h-11 w-full rounded-xl border border-brand bg-brand px-4 py-2 font-display text-sm uppercase text-primary-foreground sm:w-auto"
      >
        {showCreate ? "ফর্ম বন্ধ করুন" : "+ নতুন ইউজার তৈরি"}
      </button>
      {createOk && <p className="mb-3 break-words text-sm text-accent">{createOk}</p>}
      {showCreate && (
        <div className="mb-4 min-w-0 space-y-3 rounded-xl border border-line p-3.5 sm:p-4">
          <p className="font-display uppercase text-muted-foreground">নতুন ইউজার তৈরি</p>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-sm text-muted-foreground">
              নাম *
              <input
                className={`${inputCls} mt-1`}
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="পুরো নাম"
                autoComplete="off"
              />
            </label>
            <label className="min-w-0 text-sm text-muted-foreground">
              ইমেইল *
              <input
                className={`${inputCls} mt-1`}
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="name@example.com"
                autoComplete="off"
              />
            </label>
            <label className="min-w-0 text-sm text-muted-foreground">
              পাসওয়ার্ড * (কমপক্ষে ৮ অক্ষর, অক্ষর ও সংখ্যা)
              <input
                className={`${inputCls} mt-1`}
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="পাসওয়ার্ড দিন"
                autoComplete="new-password"
              />
            </label>
            <label className="min-w-0 text-sm text-muted-foreground">
              মোবাইল (ঐচ্ছিক)
              <input
                className={`${inputCls} mt-1`}
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="01XXXXXXXXX"
                autoComplete="off"
              />
            </label>
            <label className="min-w-0 text-sm text-muted-foreground">
              রেফারার কোড / ইমেইল (ঐচ্ছিক)
              <input
                className={`${inputCls} mt-1`}
                value={form.referrer}
                onChange={(e) => setForm({ ...form, referrer: e.target.value })}
                placeholder="রেফারেল কোড বা ইমেইল"
                autoComplete="off"
              />
            </label>
            <label className="min-w-0 text-sm text-muted-foreground">
              ধরন *
              <select
                className={`${inputCls} mt-1`}
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as "user" | "admin" })}
              >
                <option value="user">সাধারণ ইউজার</option>
                <option value="admin">Admin</option>
              </select>
            </label>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            অ্যাক্টিভ করে তৈরি করুন (কমিশন পাওয়ার যোগ্য)
          </label>
          {form.role === "admin" && (
            <p className="text-sm text-destructive">
              সতর্কতা: Admin পুরো প্যানেল ও টাকার কাজ করতে পারবেন। নিশ্চিত হয়ে তৈরি করুন।
            </p>
          )}
          {createErr && <p className="break-words text-sm text-destructive">{createErr}</p>}
          <button
            disabled={creating}
            onClick={async () => {
              if (
                form.role === "admin" &&
                !confirmBn(`${form.fullName || form.email}-কে Admin হিসেবে তৈরি করবেন? তিনি পুরো প্যানেল ও টাকার কাজ করতে পারবেন।`)
              )
                return;
              setCreating(true);
              setCreateErr("");
              setCreateOk("");
              try {
                const res = await createUser({ data: form });
                setCreateOk(
                  `তৈরি হয়েছে: ${res.email} (${res.role === "admin" ? "Admin" : "সাধারণ ইউজার"}), রেফারেল কোড ${res.referralCode}। পাসওয়ার্ডটি ইউজারকে নিরাপদে জানিয়ে দিন।`,
                );
                setForm({ fullName: "", email: "", password: "", phone: "", referrer: "", role: "user", isActive: false });
                setShowCreate(false);
                setQ(res.email);
                setPage(0);
                await qc.invalidateQueries({ queryKey: ["admin"] });
              } catch (e2) {
                setCreateErr(e2 instanceof Error ? e2.message : "ইউজার তৈরি করা যায়নি");
              } finally {
                setCreating(false);
              }
            }}
            className="min-h-11 w-full rounded-xl border border-brand bg-brand px-4 py-2 font-display text-sm uppercase text-primary-foreground disabled:opacity-40 sm:w-auto"
          >
            {creating ? "তৈরি হচ্ছে..." : "ইউজার তৈরি করুন"}
          </button>
        </div>
      )}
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
            {u.is_admin ? <span className="ml-1 text-xs text-accent">ADMIN</span> : null}
            <span className="block text-xs text-muted-foreground">
              {u.phone} · {u.referral_code}
            </span>
          </span>,
          taka(u.wallet_balance),
          u.is_active ? <span className="text-accent">অ্যাক্টিভ</span> : "ইনঅ্যাক্টিভ",
          <span className="flex gap-1">
            <input
              className="min-h-11 w-full min-w-0 flex-1 rounded-lg border border-line bg-ink px-2 py-1 text-sm text-foreground md:w-20 md:flex-none"
              placeholder="±৳"
              value={amounts[u.id] ?? ""}
              onChange={(e) => setAmounts({ ...amounts, [u.id]: e.target.value })}
            />
            <button
              disabled={busy === u.id}
              onClick={async () => {
                const amt = Math.round(Number(amounts[u.id]) * 100) / 100;
                if (!Number.isFinite(amt) || amt === 0) return;
                if (
                  !confirmBn(
                    `${u.full_name || "নামহীন"}-এর ওয়ালেটে ${amt > 0 ? taka(amt) + " যোগ" : taka(-amt) + " কেটে নেওয়া"} হবে।\nবর্তমান ব্যালেন্স: ${taka(u.wallet_balance)}। নিশ্চিত?`,
                  )
                )
                  return;
                setBusy(u.id);
                setErr("");
                try {
                  await wallet({ data: { userId: u.id, amount: amt, description: "অ্যাডমিন সমন্বয়" } });
                  setAmounts({ ...amounts, [u.id]: "" });
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "সমন্বয় করা যায়নি");
                } finally {
                  setBusy("");
                }
              }}
              className="border border-line px-2 py-1 min-h-11 text-sm disabled:opacity-40"
            >
              {busy === u.id ? "অপেক্ষা..." : "প্রয়োগ"}
            </button>
          </span>,
          <span className="flex flex-wrap gap-2">
            <button
              disabled={busy === u.id}
              onClick={async () => {
                if (
                  !confirmBn(
                    u.is_active
                      ? `${u.full_name || "নামহীন"}-কে ইনঅ্যাক্টিভ করবেন? তিনি কমিশন/উত্তোলন সুবিধা পাবেন না।`
                      : `${u.full_name || "নামহীন"}-কে অ্যাক্টিভ করবেন?`,
                  )
                )
                  return;
                setBusy(u.id);
                setErr("");
                try {
                  await setActive({ data: { userId: u.id, isActive: !u.is_active } });
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "স্ট্যাটাস বদলানো যায়নি");
                } finally {
                  setBusy("");
                }
              }}
              className="min-h-11 px-2 text-sm text-brand disabled:opacity-40"
            >
              {u.is_active ? "ইনঅ্যাক্টিভ" : "অ্যাক্টিভ"} করুন
            </button>
            <button
              disabled={busy === u.id}
              onClick={async () => {
                if (
                  !confirmBn(
                    u.is_admin
                      ? `${u.full_name || "নামহীন"}-এর অ্যাডমিন অধিকার সরিয়ে নেবেন?`
                      : `${u.full_name || "নামহীন"}-কে অ্যাডমিন করবেন? তিনি পুরো প্যানেল ও টাকার কাজ করতে পারবেন।`,
                  )
                )
                  return;
                setBusy(u.id);
                setErr("");
                try {
                  await setRole({ data: { userId: u.id, makeAdmin: !u.is_admin } });
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "রোল বদলানো যায়নি");
                } finally {
                  setBusy("");
                }
              }}
              className="min-h-11 px-2 text-sm text-accent disabled:opacity-40"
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
            className="border border-line px-3 py-1 min-h-11 disabled:opacity-40"
          >
            ← আগের
          </button>
          <span className="text-muted-foreground">
            {page + 1} / {pages}
          </span>
          <button
            disabled={page + 1 >= pages}
            onClick={() => setPage(page + 1)}
            className="border border-line px-3 py-1 min-h-11 disabled:opacity-40"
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
  const [busy, setBusy] = useState("");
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
                disabled={busy === w.id}
                onClick={async () => {
                  if (
                    !confirmBn(
                      `${userName(w.user_id)}-এর ${taka(w.amount)} উত্তোলন অনুমোদন করবেন?\nমাধ্যম: ${w.method} · ${w.account_number}\nঅনুমোদন হলে ওয়ালেট থেকে টাকা কেটে যাবে। আগে নিজে টাকা পাঠিয়েছেন তো?`,
                    )
                  )
                    return;
                  setBusy(w.id);
                  setErr("");
                  try {
                    await process({ data: { id: w.id, approve: true } });
                    await qc.invalidateQueries({ queryKey: ["admin"] });
                  } catch (e2) {
                    setErr(e2 instanceof Error ? e2.message : "প্রসেস করা যায়নি");
                  } finally {
                    setBusy("");
                  }
                }}
                className="min-h-11 px-2 text-sm text-accent disabled:opacity-40"
              >
                {busy === w.id ? "অপেক্ষা..." : "অনুমোদন"}
              </button>
              <button
                disabled={busy === w.id}
                onClick={async () => {
                  if (
                    !confirmBn(
                      `${userName(w.user_id)}-এর ${taka(w.amount)} উত্তোলন বাতিল করবেন?\nটাকা ওয়ালেটেই থেকে যাবে।`,
                    )
                  )
                    return;
                  setBusy(w.id);
                  setErr("");
                  try {
                    await process({ data: { id: w.id, approve: false } });
                    await qc.invalidateQueries({ queryKey: ["admin"] });
                  } catch (e2) {
                    setErr(e2 instanceof Error ? e2.message : "প্রসেস করা যায়নি");
                  } finally {
                    setBusy("");
                  }
                }}
                className="min-h-11 px-2 text-sm text-destructive disabled:opacity-40"
              >
                {busy === w.id ? "অপেক্ষা..." : "বাতিল"}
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
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3">
          <div>
            <label className="text-xs uppercase text-muted-foreground">শুরু</label>
            <input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label className="text-xs uppercase text-muted-foreground">শেষ</label>
            <input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card label="অর্ডার সংখ্যা" value={String(inRange.length)} />
          <Card label="ডেলিভারড বিক্রয়" value={taka(revenue)} tone="text-accent" />
          <Card label="ডেলিভারি চার্জ" value={taka(delivery)} />
          <Card label="মোট ছাড়" value={taka(discount)} tone="text-destructive" />
        </div>
      </Section>

      <Section title="সর্বাধিক বিক্রিত পণ্য">
        <div className="h-56 min-w-0 sm:h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.reports.topProducts}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip
                contentStyle={{ background: "var(--panel)", border: "1px solid var(--line)", color: "var(--foreground)", fontSize: 12 }}
              />
              <Bar dataKey="quantity" name="বিক্রি" fill="var(--brand)" />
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
          <div className="h-48 min-w-0 sm:h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={commissionByLevel}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis dataKey="level" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <Tooltip
                  contentStyle={{ background: "var(--panel)", border: "1px solid var(--line)", color: "var(--foreground)", fontSize: 12 }}
                />
                <Bar dataKey="amount" name="কমিশন" fill="var(--accent)" />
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
  const [busy, setBusy] = useState(false);

  return (
    <Section title="নোটিফিকেশন পাঠান">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          if (
            !userId &&
            !confirmBn(`সব ইউজারকে (${data.users.length} জন) এই নোটিফিকেশন পাঠাবেন?\n"${title}"`)
          )
            return;
          setBusy(true);
          setMsg("");
          setErr("");
          try {
            const res = await send({ data: { title, body, ...(userId ? { userId } : {}) } });
            setMsg(`${res.sent} জনকে পাঠানো হয়েছে।`);
            setTitle("");
            setBody("");
          } catch (e2) {
            setErr(e2 instanceof Error ? e2.message : "পাঠানো যায়নি");
          } finally {
            setBusy(false);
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
        <button
          disabled={busy}
          className="clip-diag min-h-11 w-full bg-brand px-5 py-2 font-display text-sm font-bold text-primary-foreground disabled:opacity-40 sm:w-auto"
        >
          {busy ? "পাঠানো হচ্ছে..." : "পাঠান"}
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
  const [busy, setBusy] = useState(false);

  const values =
    form ??
    (data
      ? Object.fromEntries(RULE_FIELDS.map((f) => [f.key, String(data[f.key] ?? 0)]))
      : null);

  if (error)
    return (
      <div className="panel-card space-y-3 p-5 sm:p-8">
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
          if (busy) return;
          setBusy(true);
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
          } finally {
            setBusy(false);
          }
        }}
        className="space-y-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {RULE_FIELDS.map((f) => (
            <div key={f.key}>
              <label className="mb-1 block text-xs uppercase text-muted-foreground">{f.label}</label>
              <input
                className={inputCls}
                value={values[f.key] ?? ""}
                onChange={(e) => setForm({ ...values, [f.key]: e.target.value })}
              />
            </div>
          ))}
        </div>
        {(() => {
          const total = [
            "level1_fixed", "level2_fixed", "level3_fixed", "level4_fixed",
            "level5_fixed", "level6_fixed", "level7_fixed", "level8_fixed",
          ].reduce((sum, k) => sum + (Number(values[k]) || 0), 0);
          return (
            <p className={`border px-4 py-3 text-sm ${total === 340 ? "border-line text-muted-foreground" : "border-accent text-accent"}`}>
              ৮ লেভেলের মোট কমিশন: <span className="font-display text-base">{taka(total)}</span>
              {total === 340
                ? " (মালিকের নিয়ম ৳৩৪০ = ১০০/৮০/৫০/২০/২০/২০/২০/৩০)"
                : " — সতর্কতা: মালিকের নিয়ম মোট ৳৩৪০ (১০০/৮০/৫০/২০/২০/২০/২০/৩০)। ইচ্ছা করে বদলালে সংরক্ষণ করুন।"}
              <span className="mt-1 block">
                ইনঅ্যাক্টিভ অ্যাকাউন্ট কমিশন পাবে না এবং লেভেলও দখল করবে না — উপরের অ্যাক্টিভরা এক ধাপ এগিয়ে টাকা পাবেন।
              </span>
              <span className="mt-1 block">
                কমিশন শুধুমাত্র package পণ্যে হবে — single পণ্যের অর্ডারে কমিশন ৳০। Package+single মিশ্র অর্ডারে কমিশন একবারই যাবে। কোন পণ্যে কমিশন হবে তা পণ্য এডিটের “কমিশন হবে (package)” চিহ্ন থেকে বদলানো যায়।
              </span>
            </p>
          );
        })()}
        {err && <p className="text-sm text-destructive">{err}</p>}
        {msg && <p className="text-sm text-accent">{msg}</p>}
        <button
          disabled={busy}
          className="clip-diag min-h-11 w-full bg-brand px-6 py-2.5 font-display font-bold text-primary-foreground disabled:opacity-40 sm:w-auto"
        >
          {busy ? "সংরক্ষণ হচ্ছে..." : "সংরক্ষণ করুন"}
        </button>
      </form>
    </Section>
  );
}

/* ---------------- Site settings ---------------- */

const SITE_TOGGLES: { key: string; label: string; hint: string }[] = [
  { key: "show_splash", label: "Splash / flash animation (পাতা-পাখি)", hint: "বন্ধ থাকলে website সরাসরি খুলবে; চালু করলে খোলার সময় animation দেখাবে" },
  { key: "show_hero", label: "হোমপেজের প্রথম section (হাতে পেয়ে টাকা)", hint: "বন্ধ থাকলে homepage-এ দেখাবে না" },
  { key: "show_featured", label: "ফিচার্ড পণ্যের section", hint: "homepage-এ ফিচার্ড পণ্য" },
  { key: "show_products", label: "সব পণ্যের section", hint: "homepage-এর মূল পণ্যের তালিকা" },
  { key: "show_group_filter", label: "গ্রুপ ফিল্টার", hint: "পণ্যের উপরে গ্রুপ বাছাইয়ের বোতাম" },
  { key: "show_footer", label: "Footer (নিচের অংশ)", hint: "homepage-এর একদম নিচের অংশ" },
  { key: "show_benefits", label: "কেন আমাদের থেকে কিনবেন section", hint: "সুবিধার তালিকা" },
  { key: "show_how_order", label: "কীভাবে অর্ডার করবেন section", hint: "অর্ডারের ধাপ" },
  { key: "show_faq", label: "সাধারণ প্রশ্ন (FAQ) section", hint: "প্রশ্ন-উত্তর" },
  { key: "show_cta", label: "কেনার বাটন (কার্টে যোগ / এখনই কিনুন)", hint: "product card ও product page-এর CTA বাটন" },
  { key: "coupons_enabled", label: "কুপন ব্যবহার", hint: "checkout-এ কুপন কোডের ঘর" },
  { key: "registration_enabled", label: "নতুন রেজিস্ট্রেশন", hint: "নতুন অ্যাকাউন্ট খোলার অপশন" },
  { key: "withdrawals_enabled", label: "উত্তোলনের অনুরোধ", hint: "user dashboard-এ টাকা উত্তোলনের ফর্ম" },
];
const SITE_TEXTS: { key: string; label: string; def: string }[] = [
  { key: "hero_title", label: "প্রথম section-এর শিরোনাম", def: "পণ্য হাতে পেয়ে টাকা" },
  { key: "hero_subtitle", label: "প্রথম section-এর লেখা", def: "কার্ড লাগবে না — শুধু নাম, মোবাইল আর ঠিকানা।" },
  { key: "featured_title", label: "ফিচার্ড section-এর শিরোনাম", def: "ফিচার্ড" },
  { key: "products_title", label: "সব পণ্য section-এর শিরোনাম", def: "সব পণ্য" },
];

function SiteSettings() {
  const qc = useQueryClient();
  const fetchSite = useServerFn(getSiteSettings);
  const save = useServerFn(saveSiteSettings);
  const fetchBackup = useServerFn(getBackupData);
  const [backupBusy, setBackupBusy] = useState(false);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["site-settings"],
    queryFn: () => fetchSite(),
    retry: 1,
  });
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const values = form ?? data;
  if (error)
    return (
      <div className="panel-card space-y-3 p-5 sm:p-8">
        <p className="text-destructive">সেটিংস লোড করা যায়নি।</p>
        <button onClick={() => refetch()} className="border border-line px-4 py-2 text-sm text-foreground">আবার চেষ্টা করুন</button>
      </div>
    );
  if (isLoading || !values) return <p className="text-muted-foreground">লোড হচ্ছে...</p>;
  return (
    <Section title="সাইট সেটিংস — section ও feature চালু/বন্ধ">
      <p className="mb-4 text-sm text-muted-foreground">
        কোন section বা feature বন্ধ করলে তা website থেকে লুকিয়ে যাবে, মুছে যাবে না। পরে যেকোনো সময় আবার চালু করা যাবে।
        শিরোনাম বদলাতে লেখা edit করুন; “default-এ ফেরান” চাপলে আগের লেখা ফিরে আসবে।
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true); setMsg(""); setErr("");
          try {
            await save({ data: { settings: values } });
            setMsg("সেটিংস সংরক্ষণ হয়েছে। Website-এ এখনই দেখা যাবে।");
            await qc.invalidateQueries({ queryKey: ["site-settings"] });
          } catch (e2) {
            setErr(e2 instanceof Error ? e2.message : "সংরক্ষণ করা যায়নি");
          } finally { setBusy(false); }
        }}
        className="space-y-5"
      >
        <div className="grid gap-2 md:grid-cols-2">
          {SITE_TOGGLES.map((t) => (
            <label key={t.key} className="flex min-h-11 min-w-0 cursor-pointer items-center justify-between gap-3 rounded-2xl border border-line/60 bg-ink p-3.5">
              <span>
                <span className="block text-sm text-foreground">{t.label}</span>
                <span className="block text-xs text-muted-foreground">{t.hint}</span>
              </span>
              <input
                type="checkbox"
                className="h-6 w-6 shrink-0"
                checked={values[t.key] === "1"}
                onChange={(e) => setForm({ ...values, [t.key]: e.target.checked ? "1" : "0" })}
              />
            </label>
          ))}
        </div>
        <div>
          <label className="mb-1 block text-xs uppercase text-muted-foreground">Default theme (নতুন visitor-এর জন্য)</label>
          <select
            className={inputCls}
            value={values["default_theme"] === "dark" ? "dark" : "light"}
            onChange={(e) => setForm({ ...values, default_theme: e.target.value })}
          >
            <option value="dark">Dark mode</option>
            <option value="light">Light mode</option>
          </select>
          <p className="mt-1 text-xs text-muted-foreground">Header-এর সূর্য/চাঁদ বাটনে প্রত্যেকে নিজের পছন্দ বেছে নিতে পারবে; সেই পছন্দই থাকবে।</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {SITE_TEXTS.map((t) => (
            <div key={t.key}>
              <label className="mb-1 block text-xs uppercase text-muted-foreground">{t.label}</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input className={inputCls} value={values[t.key] ?? ""} maxLength={300}
                  onChange={(e) => setForm({ ...values, [t.key]: e.target.value })} />
                <button type="button" className="min-h-11 shrink-0 border border-line px-3 text-xs text-muted-foreground"
                  onClick={() => setForm({ ...values, [t.key]: t.def })}>default-এ ফেরান</button>
              </div>
            </div>
          ))}
        </div>
        {err && <p className="text-sm text-destructive">{err}</p>}
        {msg && <p className="text-sm text-accent">{msg}</p>}
        <button disabled={busy} className="clip-diag min-h-11 w-full bg-brand px-5 py-2 font-display text-sm font-bold text-primary-foreground disabled:opacity-40 sm:w-auto">
          {busy ? "সেভ হচ্ছে..." : "সেটিংস সেভ করুন"}
        </button>
      </form>
      <ReconcileCard />
      <div className="mt-6 rounded-2xl border border-line/60 bg-ink p-4">
        <p className="text-sm font-bold text-foreground">ডেটা ব্যাকআপ</p>
        <p className="mt-1 text-xs text-muted-foreground">
          সব পণ্য, অর্ডার, ইউজার, ওয়ালেট ও সেটিংস এক ফাইলে ডাউনলোড হবে। সপ্তাহে একবার ডাউনলোড করে নিজের Drive বা কম্পিউটারে রেখে দিন।
        </p>
        <button
          type="button"
          disabled={backupBusy}
          className="mt-3 min-h-11 w-full border border-line px-5 py-2 text-sm font-bold text-foreground disabled:opacity-40 sm:w-auto"
          onClick={async () => {
            if (backupBusy) return;
            setBackupBusy(true); setErr(""); setMsg("");
            try {
              const backup = await fetchBackup();
              const blob = new Blob([backup], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `cartiva-backup-${new Date().toISOString().slice(0, 10)}.json`;
              // Some browsers only honour the download when the anchor is
              // in the document; revoke late so the download can start.
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 10_000);
              setMsg("ব্যাকআপ ডাউনলোড হয়েছে। ফাইলটি নিরাপদ জায়গায় রাখুন।");
            } catch (e2) {
              setErr(e2 instanceof Error ? e2.message : "ব্যাকআপ ডাউনলোড করা যায়নি");
            } finally { setBackupBusy(false); }
          }}
        >
          {backupBusy ? "ব্যাকআপ তৈরি হচ্ছে..." : "ব্যাকআপ ডাউনলোড করুন"}
        </button>
      </div>
    </Section>
  );
}

/* ---------------- Reconcile / health report ---------------- */

// Read-only money-drift check. Every number should normally be 0 (pending
// counts are just work waiting). Nothing here fixes anything by itself —
// a non-zero mismatch is investigated and repaired deliberately.
function ReconcileCard() {
  const fetchReport = useServerFn(getReconcileReport);
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["reconcile-report"],
    queryFn: () => fetchReport(),
    retry: 1,
  });
  const rows: { label: string; value: string; bad: boolean }[] = data
    ? [
        {
          label: "ওয়ালেট ব্যালান্স ও লেজারের হিসাব মিলছে না এমন ইউজার",
          value: `${data.walletMismatches} জন`,
          bad: data.walletMismatches > 0,
        },
        {
          label: "ডেলিভারি হয়েছে কিন্তু কমিশন দেওয়া হয়নি এমন অর্ডার",
          value: `${data.deliveredUnpaidCommission}টি`,
          bad: data.deliveredUnpaidCommission > 0,
        },
        {
          label: "বাতিল হয়েছে কিন্তু স্টক/কমিশন/কুপন ফেরত বাকি এমন অর্ডার",
          value: `${data.cancelledUnrestored}টি`,
          bad: data.cancelledUnrestored > 0,
        },
        {
          label: "ঋণাত্মক (negative) স্টকের পণ্য",
          value: `${data.negativeStock}টি`,
          bad: data.negativeStock > 0,
        },
        {
          label: "পেন্ডিং উত্তোলনের অনুরোধ",
          value:
            data.pendingWithdrawals.count === 0
              ? "০টি"
              : `${data.pendingWithdrawals.count}টি (সবচেয়ে পুরনোটি ${data.pendingWithdrawals.oldestAgeDays ?? 0} দিনের)`,
          bad: (data.pendingWithdrawals.oldestAgeDays ?? 0) >= 3,
        },
        {
          label: "পেন্ডিং অর্ডার",
          value:
            data.pendingOrders.count === 0
              ? "০টি"
              : `${data.pendingOrders.count}টি (সবচেয়ে পুরনোটি ${data.pendingOrders.oldestAgeDays ?? 0} দিনের)`,
          bad: (data.pendingOrders.oldestAgeDays ?? 0) >= 3,
        },
      ]
    : [];
  return (
    <div className="mt-6 rounded-2xl border border-line/60 bg-ink p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-foreground">হিসাব মিল ও স্বাস্থ্য রিপোর্ট</p>
        <button
          type="button"
          disabled={isFetching}
          onClick={() => refetch()}
          className="min-h-11 border border-line px-3 py-1 text-xs text-foreground disabled:opacity-40"
        >
          {isFetching ? "দেখা হচ্ছে..." : "আবার দেখুন"}
        </button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        টাকার হিসাবে কোনো গরমিল আছে কিনা এখানে দেখা যাবে। সব সংখ্যা ০ থাকাই স্বাভাবিক। এই রিপোর্ট
        শুধু দেখায়, নিজে থেকে কিছু ঠিক করে না।
      </p>
      {isLoading ? (
        <p className="mt-3 text-sm text-muted-foreground">লোড হচ্ছে...</p>
      ) : error ? (
        <p className="mt-3 text-sm text-destructive">
          রিপোর্ট লোড করা যায়নি। {error.message}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((r) => (
            <li
              key={r.label}
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-line/60 bg-panel px-3 py-2.5"
            >
              <span className="min-w-0 text-sm text-muted-foreground">{r.label}</span>
              <span
                className={`shrink-0 font-display text-sm font-bold tabular-nums ${
                  r.bad ? "text-destructive" : "text-accent"
                }`}
              >
                {r.value}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
