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
  createManualOrder,
  updateOrderInfo,
  setOrderItems,
  deleteOrderAdmin,
  updateHistoryNote,
  deleteHistoryEntry,
  updateUserProfile,
  deleteUserAdmin,
  saveAddressAdmin,
  deleteAddressAdmin,
  deleteWishlistAdmin,
  updateWalletTxNote,
  voidWalletTx,
  createWithdrawalAdmin,
  updateWithdrawalAdmin,
  deleteWithdrawalAdmin,
  updateNotification,
  deleteNotification,
  saveReviewAdmin,
  deleteReviewAdmin,
  resetCommissionSettings,
  resetSiteSettings,
  updateOrderCourier,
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
  ["transactions", "লেনদেন"],
  ["reviews", "রিভিউ"],
  ["reports", "রিপোর্ট"],
  ["notify", "নোটিফিকেশন"],
  ["rules", "রেফারেল নিয়ম"],
  ["courier", "কুরিয়ার/COD"],
  ["audit", "অডিট লগ"],
  ["settings", "সেটিংস"],
] as const;

// Staff see only operational tabs; money/role/settings tabs are admin-only
// (server functions enforce the same split).
const STAFF_TABS = ["overview", "orders", "products", "stock", "reviews", "notify", "courier"];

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
  { key: "commission_min_paid", label: "কমিশন পেতে package-এর পরিশোধিত মূল্য কমপক্ষে (৳)", hint: "ছাড়ের পর package-এর দাম এর কম হলে (যেমন 100% coupon-এ ফ্রি) কোনো কমিশন যাবে না। Default ৩৪০ = পুরো ৮ লেভেলের মোট।" },
];

function AdminPanel() {
  const [tab, setTab] = useState<TabKey>("overview");
  const fetchAdmin = useServerFn(getAdminData);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["admin"],
    queryFn: () => fetchAdmin(),
    retry: 1,
    refetchInterval: 30_000,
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
          {TABS.filter(([key]) => data?.actorRole !== "staff" || STAFF_TABS.includes(key)).map(([key, label]) => (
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
            {tab === "transactions" && <Transactions data={data} />}
            {tab === "reviews" && <Reviews data={data} />}
            {tab === "reports" && <Reports data={data} />}
            {tab === "notify" && <Notify data={data} />}
            {tab === "courier" && <Courier data={data} />}
            {tab === "audit" && <AuditLog data={data} />}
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
const smallBtn =
  "min-h-11 shrink-0 rounded-lg border border-line px-3 py-1 text-sm text-foreground disabled:opacity-40";
const dangerBtn =
  "min-h-11 shrink-0 rounded-lg border border-destructive/60 px-3 py-1 text-sm text-destructive disabled:opacity-40";
const primaryBtn =
  "min-h-11 w-full rounded-xl border border-brand bg-brand px-4 py-2 font-display text-sm uppercase text-primary-foreground disabled:opacity-40 sm:w-auto";

const TX_KIND_BN: Record<string, string> = {
  referral: "কমিশন",
  purchase_cashback: "ক্যাশব্যাক",
  reversal: "কমিশন ফেরত",
  withdrawal: "উত্তোলন",
  adjustment: "ম্যানুয়াল সমন্বয়",
};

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


function ManualOrderForm({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const create = useServerFn(createManualOrder);
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [insideDhaka, setInsideDhaka] = useState(true);
  const [delivery, setDelivery] = useState("");
  const [rows, setRows] = useState<{ productId: string; quantity: string }[]>([
    { productId: "", quantity: "1" },
  ]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  const subtotal = rows.reduce((sum, r) => {
    const prod = data.products.find((x) => x.id === r.productId);
    return sum + (prod ? Number(prod.price) * (Number(r.quantity) || 0) : 0);
  }, 0);

  return (
    <div className="mb-4">
      <button onClick={() => setOpen(!open)} className={primaryBtn}>
        {open ? "ফর্ম বন্ধ করুন" : "+ ম্যানুয়াল অর্ডার তৈরি"}
      </button>
      {ok && <p className="mt-2 text-sm text-accent">{ok}</p>}
      {open && (
        <div className="mt-3 space-y-3 rounded-xl border border-line p-3.5 sm:p-4">
          <p className="text-sm text-muted-foreground">
            ফোনে/সরাসরি পাওয়া অর্ডার এখানে তুলুন। স্টক সঙ্গে সঙ্গে কমবে, মোট সার্ভারে হিসাব হবে।
            ক্রেতার অ্যাকাউন্ট না থাকলে আগে ইউজার tab থেকে ইউজার তৈরি করুন।
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-muted-foreground">
              ইউজার *
              <select
                className={`${inputCls} mt-1`}
                value={userId}
                onChange={(e) => {
                  setUserId(e.target.value);
                  const u = data.users.find((x) => x.id === e.target.value);
                  if (u) {
                    setName(u.full_name);
                    setPhone(u.phone);
                  }
                }}
              >
                <option value="">ইউজার বেছে নিন</option>
                {data.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name || "নামহীন"} · {u.phone} · {u.email}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-muted-foreground">
              ক্রেতার নাম *
              <input className={`${inputCls} mt-1`} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="text-sm text-muted-foreground">
              মোবাইল *
              <input className={`${inputCls} mt-1`} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" />
            </label>
            <label className="text-sm text-muted-foreground">
              ডেলিভারি চার্জ (খালি রাখলে নিয়ম অনুযায়ী)
              <input className={`${inputCls} mt-1`} value={delivery} onChange={(e) => setDelivery(e.target.value)} placeholder="যেমন ৬০" inputMode="decimal" />
            </label>
          </div>
          <label className="block text-sm text-muted-foreground">
            ঠিকানা *
            <textarea className={`${inputCls} mt-1`} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
          </label>
          <label className="block text-sm text-muted-foreground">
            নোট (ঐচ্ছিক)
            <input className={`${inputCls} mt-1`} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-foreground">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={insideDhaka} onChange={(e) => setInsideDhaka(e.target.checked)} />
            ঢাকার ভেতরে ডেলিভারি
          </label>
          <div className="space-y-2">
            <p className="font-display text-xs uppercase text-muted-foreground">পণ্য *</p>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_5rem_auto] items-center gap-2">
                <select
                  className={inputCls}
                  value={r.productId}
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, productId: e.target.value } : x)))}
                >
                  <option value="">পণ্য বেছে নিন</option>
                  {data.products.map((prod) => (
                    <option key={prod.id} value={prod.id}>
                      {prod.name} — {taka(prod.price)} (স্টক {prod.stock}){prod.is_active ? "" : " · নিষ্ক্রিয়"}
                    </option>
                  ))}
                </select>
                <input
                  className={inputCls}
                  value={r.quantity}
                  inputMode="numeric"
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))}
                  aria-label="পরিমাণ"
                />
                <button
                  className={dangerBtn}
                  disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                >
                  বাদ
                </button>
              </div>
            ))}
            <button className={smallBtn} onClick={() => setRows([...rows, { productId: "", quantity: "1" }])}>
              + আরেকটি পণ্য
            </button>
            <p className="text-sm text-muted-foreground">
              পণ্যমূল্য: <span className="font-display text-brand">{taka(subtotal)}</span>
              {delivery !== "" && <> · ডেলিভারিসহ মোট: <span className="font-display text-brand">{taka(subtotal + (Number(delivery) || 0))}</span></>}
            </p>
          </div>
          {err && <p className="text-sm text-destructive">{err}</p>}
          <button
            disabled={busy}
            className={primaryBtn}
            onClick={async () => {
              if (!confirmBn(`${name || "ক্রেতা"}-এর জন্য ${taka(subtotal)} পণ্যমূল্যের ম্যানুয়াল অর্ডার তৈরি করবেন?\nস্টক সঙ্গে সঙ্গে কমে যাবে।`)) return;
              setBusy(true);
              setErr("");
              setOk("");
              try {
                const res = await create({
                  data: {
                    userId,
                    customerName: name,
                    phone,
                    address,
                    note,
                    insideDhaka,
                    deliveryCharge: delivery === "" ? null : Number(delivery),
                    items: rows
                      .filter((r) => r.productId)
                      .map((r) => ({ id: r.productId, quantity: Number(r.quantity) || 0 })),
                  },
                });
                setOk(`ম্যানুয়াল অর্ডার তৈরি হয়েছে — মোট ${taka(res.total)}।`);
                setOpen(false);
                setRows([{ productId: "", quantity: "1" }]);
                setAddress("");
                setNote("");
                setDelivery("");
                await qc.invalidateQueries({ queryKey: ["admin"] });
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : "অর্ডার তৈরি করা যায়নি");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "তৈরি হচ্ছে..." : "অর্ডার তৈরি করুন"}
          </button>
        </div>
      )}
    </div>
  );
}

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
      <ManualOrderForm data={data} />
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
                {detail && (
                  <OrderCrud
                    key={detail.order.id + detail.order.updated_at}
                    detail={detail}
                    data={data}
                    reload={() => loadDetail(o.id)}
                    onDeleted={() => {
                      setOpenId(null);
                      setDetail(null);
                    }}
                  />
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


type OrderDetail = Awaited<ReturnType<typeof getAdminOrderDetail>>;

function OrderCrud({
  detail,
  data,
  reload,
  onDeleted,
}: {
  detail: OrderDetail;
  data: AdminData;
  reload: () => Promise<void>;
  onDeleted: () => void;
}) {
  const qc = useQueryClient();
  const saveInfo = useServerFn(updateOrderInfo);
  const saveItems = useServerFn(setOrderItems);
  const deleteOrder = useServerFn(deleteOrderAdmin);
  const saveHist = useServerFn(updateHistoryNote);
  const deleteHist = useServerFn(deleteHistoryEntry);
  const o = detail.order;
  const [name, setName] = useState(o.customer_name);
  const [phone, setPhone] = useState(o.phone);
  const [address, setAddress] = useState(o.address);
  const [note, setNote] = useState(o.note);
  const [insideDhaka, setInsideDhaka] = useState(o.is_inside_dhaka);
  const [delivery, setDelivery] = useState(String(o.delivery_charge));
  const [rows, setRows] = useState(
    detail.items.map((it) => ({
      productId: it.product_id ?? "",
      quantity: String(it.quantity),
      unitPrice: String(it.unit_price),
    })),
  );
  const [histId, setHistId] = useState("");
  const [histNote, setHistNote] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const itemsEditable = o.status === "pending" || o.status === "confirmed";
  const itemsSubtotal = rows.reduce(
    (sum, r) => sum + (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0),
    0,
  );

  async function run(key: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusy(key);
    setErr("");
    setOk("");
    try {
      await fn();
      setOk(okMsg);
      await qc.invalidateQueries({ queryKey: ["admin"] });
      await reload();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "কাজটি করা যায়নি");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="mt-4 space-y-4 border-t border-line pt-4">
      <p className="font-display text-xs uppercase text-muted-foreground">অর্ডার edit / মুছুন</p>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {ok && <p className="text-sm text-accent">{ok}</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-muted-foreground">
          ক্রেতার নাম
          <input className={`${inputCls} mt-1`} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="text-sm text-muted-foreground">
          মোবাইল
          <input className={`${inputCls} mt-1`} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="text-sm text-muted-foreground sm:col-span-2">
          ঠিকানা
          <textarea className={`${inputCls} mt-1`} rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
        </label>
        <label className="text-sm text-muted-foreground">
          নোট
          <input className={`${inputCls} mt-1`} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="text-sm text-muted-foreground">
          ডেলিভারি চার্জ (৳)
          <input className={`${inputCls} mt-1`} value={delivery} inputMode="decimal" onChange={(e) => setDelivery(e.target.value)} />
        </label>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm text-foreground">
        <input type="checkbox" className="h-5 w-5 shrink-0" checked={insideDhaka} onChange={(e) => setInsideDhaka(e.target.checked)} />
        ঢাকার ভেতরে ডেলিভারি
      </label>
      <button
        disabled={busy !== ""}
        className={smallBtn}
        onClick={() =>
          run(
            "info",
            () =>
              saveInfo({
                data: {
                  orderId: o.id,
                  customerName: name,
                  phone,
                  address,
                  note,
                  insideDhaka,
                  deliveryCharge: Number(delivery),
                },
              }),
            "অর্ডারের তথ্য সংরক্ষণ হয়েছে।",
          )
        }
      >
        {busy === "info" ? "সেভ হচ্ছে..." : "তথ্য সেভ করুন"}
      </button>
      {(o.status === "delivered" || o.status === "cancelled") && (
        <p className="text-xs text-muted-foreground">
          ডেলিভারি/বাতিল অর্ডারে নাম-ঠিকানা-নোট বদলানো যাবে, কিন্তু ডেলিভারি চার্জ বদলানো যাবে না (হিসাব ভেঙে যাবে)।
        </p>
      )}

      <div className="space-y-2">
        <p className="font-display text-xs uppercase text-muted-foreground">পণ্য edit (যোগ / বাদ / পরিমাণ / দাম)</p>
        {!itemsEditable ? (
          <p className="text-sm text-muted-foreground">
            এই অর্ডারের পণ্য এখন বদলানো যাবে না — শুধু পেন্ডিং/কনফার্ম অর্ডারে পণ্য edit করা যায়, নইলে স্টক ও কমিশনের হিসাব ভেঙে যাবে।
          </p>
        ) : (
          <>
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_4.5rem_6rem_auto] items-center gap-2">
                <select
                  className={inputCls}
                  value={r.productId}
                  onChange={(e) => {
                    const prod = data.products.find((x) => x.id === e.target.value);
                    setRows(
                      rows.map((x, j) =>
                        j === i
                          ? { ...x, productId: e.target.value, unitPrice: prod ? String(prod.price) : x.unitPrice }
                          : x,
                      ),
                    );
                  }}
                >
                  <option value="">পণ্য বেছে নিন</option>
                  {data.products.map((prod) => (
                    <option key={prod.id} value={prod.id}>
                      {prod.name} (স্টক {prod.stock})
                    </option>
                  ))}
                </select>
                <input
                  className={inputCls}
                  value={r.quantity}
                  inputMode="numeric"
                  aria-label="পরিমাণ"
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))}
                />
                <input
                  className={inputCls}
                  value={r.unitPrice}
                  inputMode="decimal"
                  aria-label="একক দাম"
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, unitPrice: e.target.value } : x)))}
                />
                <button className={dangerBtn} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                  বাদ
                </button>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={smallBtn}
                onClick={() => setRows([...rows, { productId: "", quantity: "1", unitPrice: "" }])}
              >
                + পণ্য যোগ
              </button>
              <span className="text-sm text-muted-foreground">
                নতুন পণ্যমূল্য: <span className="font-display text-brand">{taka(itemsSubtotal)}</span>
              </span>
              <button
                disabled={busy !== ""}
                className={smallBtn}
                onClick={() => {
                  if (!confirmBn("অর্ডারের পণ্য বদলাবেন?\nস্টক ও মোট হিসাব সঙ্গে সঙ্গে মিলিয়ে দেওয়া হবে।")) return;
                  run(
                    "items",
                    () =>
                      saveItems({
                        data: {
                          orderId: o.id,
                          items: rows
                            .filter((r) => r.productId)
                            .map((r) => ({
                              productId: r.productId,
                              quantity: Number(r.quantity) || 0,
                              unitPrice: Number(r.unitPrice) || 0,
                            })),
                        },
                      }),
                    "পণ্য সংরক্ষণ হয়েছে — স্টক ও মোট মিলিয়ে দেওয়া হয়েছে।",
                  );
                }}
              >
                {busy === "items" ? "সেভ হচ্ছে..." : "পণ্য সেভ করুন"}
              </button>
            </div>
          </>
        )}
      </div>

      <div className="space-y-2">
        <p className="font-display text-xs uppercase text-muted-foreground">স্ট্যাটাস হিস্ট্রির নোট edit / মুছুন</p>
        <p className="text-xs text-muted-foreground">
          শুধু নোটের লেখা বদলানো/মোছা যাবে — স্ট্যাটাস, সময় ও কে বদলেছেন তা audit হিসেবে থাকবে।
        </p>
        {detail.history.map((h) => (
          <div key={h.id} className="flex flex-wrap items-center gap-2 text-xs">
            <span className={statusTone(h.status)}>{ORDER_STATUS_BN[h.status] ?? h.status}</span>
            <span className="text-muted-foreground">{dateTimeBn(h.created_at)}</span>
            {histId === h.id ? (
              <>
                <input className={`${inputCls} min-w-0 flex-1`} value={histNote} onChange={(e) => setHistNote(e.target.value)} />
                <button
                  disabled={busy !== ""}
                  className={smallBtn}
                  onClick={() =>
                    run("hist", () => saveHist({ data: { id: h.id, note: histNote } }), "নোট সংরক্ষণ হয়েছে।").then(
                      () => setHistId(""),
                    )
                  }
                >
                  সেভ
                </button>
                <button className={smallBtn} onClick={() => setHistId("")}>
                  বাতিল
                </button>
              </>
            ) : (
              <>
                <span className="min-w-0 flex-1 break-words text-muted-foreground">{h.note || "(নোট নেই)"}</span>
                <button
                  className={smallBtn}
                  onClick={() => {
                    setHistId(h.id);
                    setHistNote(h.note);
                  }}
                >
                  নোট edit
                </button>
                <button
                  disabled={busy !== ""}
                  className={dangerBtn}
                  onClick={() => {
                    if (!confirmBn("এই হিস্ট্রি এন্ট্রিটি মুছে ফেলবেন?")) return;
                    run("hist", () => deleteHist({ data: { id: h.id } }), "হিস্ট্রি এন্ট্রি মোছা হয়েছে।");
                  }}
                >
                  মুছুন
                </button>
              </>
            )}
          </div>
        ))}
      </div>

      {o.status === "cancelled" && (
        <div className="rounded-xl border border-destructive/50 p-3.5">
          <p className="text-sm text-muted-foreground">
            বাতিল অর্ডার পুরোপুরি মোছা যাবে (স্টক/কমিশন/কুপন ফেরত শেষ থাকলে)। মোছার পর এই অর্ডারের রেকর্ড আর থাকবে না।
          </p>
          <button
            disabled={busy !== ""}
            className={`${dangerBtn} mt-2`}
            onClick={() => {
              if (!confirmBn(`${o.customer_name}-এর বাতিল অর্ডারটি (${taka(o.total)}) পুরোপুরি মুছে ফেলবেন?\nএটি আর ফেরত আনা যাবে না।`)) return;
              run("delete", () => deleteOrder({ data: { orderId: o.id } }), "অর্ডার মোছা হয়েছে।").then(onDeleted);
            }}
          >
            {busy === "delete" ? "মোছা হচ্ছে..." : "বাতিল অর্ডার পুরোপুরি মুছুন"}
          </button>
        </div>
      )}
    </div>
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
  const saveProfile = useServerFn(updateUserProfile);
  const deleteUser = useServerFn(deleteUserAdmin);
  const [editId, setEditId] = useState("");
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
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
    role: "user" as "user" | "admin" | "staff",
    isActive: false,
  });
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState("");
  const [createOk, setCreateOk] = useState("");

  const filtered = data.users.filter((u) =>
    `${u.full_name} ${u.phone} ${u.email} ${u.referral_code} ${u.username ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()),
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
                onChange={(e) => setForm({ ...form, role: e.target.value as "user" | "admin" | "staff" })}
              >
                <option value="user">সাধারণ ইউজার</option>
                <option value="staff">Staff (সীমিত ক্ষমতা)</option>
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
                  `তৈরি হয়েছে: ${res.email} (${res.role === "admin" ? "Admin" : res.role === "staff" ? "Staff" : "সাধারণ ইউজার"}), রেফারেল কোড ${res.referralCode}। পাসওয়ার্ডটি ইউজারকে নিরাপদে জানিয়ে দিন।`,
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
      {editId && (
        <div className="mb-4 space-y-3 rounded-xl border border-line p-3.5 sm:p-4">
          <p className="font-display uppercase text-muted-foreground">ইউজার edit</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-muted-foreground">
              নাম
              <input className={`${inputCls} mt-1`} value={editName} onChange={(e) => setEditName(e.target.value)} />
            </label>
            <label className="text-sm text-muted-foreground">
              মোবাইল
              <input className={`${inputCls} mt-1`} value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              disabled={busy !== ""}
              className={smallBtn}
              onClick={async () => {
                setBusy(editId);
                setErr("");
                try {
                  await saveProfile({ data: { userId: editId, fullName: editName, phone: editPhone } });
                  setEditId("");
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "edit করা যায়নি");
                } finally {
                  setBusy("");
                }
              }}
            >
              সেভ করুন
            </button>
            <button className={smallBtn} onClick={() => setEditId("")}>
              বাতিল
            </button>
          </div>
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
            {u.is_admin ? <span className="ml-1 text-xs text-accent">ADMIN</span> : u.is_staff ? <span className="ml-1 text-xs text-brand">STAFF</span> : null}
            <span className="block text-xs text-muted-foreground">
              {u.phone} · @{u.username} · {u.referral_code}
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
            <button
              disabled={busy === u.id}
              onClick={async () => {
                if (
                  !confirmBn(
                    u.is_staff
                      ? `${u.full_name || "নামহীন"}-এর Staff অধিকার সরিয়ে নেবেন?`
                      : `${u.full_name || "নামহীন"}-কে Staff করবেন? তিনি অর্ডার/পণ্য/স্টক/courier-এর কাজ পারবেন, টাকা/role/settings পারবেন না।`,
                  )
                )
                  return;
                setBusy(u.id);
                setErr("");
                try {
                  await setRole({ data: { userId: u.id, role: u.is_staff ? "none" : "staff" } });
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "রোল বদলানো যায়নি");
                } finally {
                  setBusy("");
                }
              }}
              className="min-h-11 px-2 text-sm text-brand disabled:opacity-40"
            >
              {u.is_staff ? "Staff সরান" : "Staff করুন"}
            </button>
            <button
              disabled={busy === u.id}
              onClick={() => {
                setEditId(u.id);
                setEditName(u.full_name);
                setEditPhone(u.phone);
              }}
              className="min-h-11 px-2 text-sm text-foreground disabled:opacity-40"
            >
              edit
            </button>
            <button
              disabled={busy === u.id}
              onClick={async () => {
                if (
                  !confirmBn(
                    `${u.full_name || "নামহীন"} (${u.email})-কে পুরোপুরি মুছে ফেলবেন?\nঅর্ডার/ওয়ালেট লেনদেন/রেফারেল থাকলে মোছা যাবে না — তখন ইনঅ্যাক্টিভ করতে হবে।`,
                  )
                )
                  return;
                setBusy(u.id);
                setErr("");
                try {
                  await deleteUser({ data: { userId: u.id } });
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "ইউজার মোছা যায়নি");
                } finally {
                  setBusy("");
                }
              }}
              className="min-h-11 px-2 text-sm text-destructive disabled:opacity-40"
            >
              মুছুন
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
      <UserAddressesWishlist data={data} />
    </Section>
  );
}

function UserAddressesWishlist({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const saveAddress = useServerFn(saveAddressAdmin);
  const deleteAddress = useServerFn(deleteAddressAdmin);
  const deleteWishlist = useServerFn(deleteWishlistAdmin);
  const [userId, setUserId] = useState("");
  const [form, setForm] = useState({
    id: "",
    label: "বাসা",
    fullName: "",
    phone: "",
    address: "",
    city: "",
    insideDhaka: true,
    isDefault: false,
  });
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const userName = (id: string) => data.users.find((u) => u.id === id)?.full_name || "—";
  const productName = (id: string) => data.products.find((x) => x.id === id)?.name || "—";
  const addresses = data.addresses.filter((a) => !userId || a.user_id === userId);
  const wishlists = data.wishlists.filter((w) => !userId || w.user_id === userId);

  async function run(key: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusy(key);
    setErr("");
    setOk("");
    try {
      await fn();
      setOk(okMsg);
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "কাজটি করা যায়নি");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="mt-6 space-y-5 border-t border-line pt-5">
      <div>
        <p className="font-display uppercase text-muted-foreground">ঠিকানা ও wishlist ব্যবস্থাপনা</p>
        <select
          className={`${inputCls} mt-2 md:w-96`}
          value={userId}
          onChange={(e) => {
            setUserId(e.target.value);
            const u = data.users.find((x) => x.id === e.target.value);
            if (u) setForm((f) => ({ ...f, id: "", fullName: u.full_name, phone: u.phone }));
          }}
        >
          <option value="">সব ইউজার (নতুন ঠিকানার জন্য ইউজার বেছে নিন)</option>
          {data.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name || "নামহীন"} · {u.phone}
            </option>
          ))}
        </select>
        {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
        {ok && <p className="mt-2 text-sm text-accent">{ok}</p>}
      </div>

      <div className="space-y-3 rounded-xl border border-line p-3.5 sm:p-4">
        <p className="font-display text-xs uppercase text-muted-foreground">
          {form.id ? "ঠিকানা edit" : "নতুন ঠিকানা যোগ"}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-muted-foreground">
            লেবেল
            <input className={`${inputCls} mt-1`} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
          </label>
          <label className="text-sm text-muted-foreground">
            নাম *
            <input className={`${inputCls} mt-1`} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </label>
          <label className="text-sm text-muted-foreground">
            মোবাইল
            <input className={`${inputCls} mt-1`} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </label>
          <label className="text-sm text-muted-foreground">
            শহর
            <input className={`${inputCls} mt-1`} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </label>
          <label className="text-sm text-muted-foreground sm:col-span-2">
            ঠিকানা *
            <textarea className={`${inputCls} mt-1`} rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </label>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex min-h-11 items-center gap-2 text-sm text-foreground">
            <input type="checkbox" className="h-5 w-5" checked={form.insideDhaka} onChange={(e) => setForm({ ...form, insideDhaka: e.target.checked })} />
            ঢাকার ভেতরে
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-foreground">
            <input type="checkbox" className="h-5 w-5" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />
            Default ঠিকানা
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy !== "" || !userId}
            className={smallBtn}
            onClick={() =>
              run(
                "address",
                () =>
                  saveAddress({
                    data: {
                      ...(form.id ? { id: form.id } : {}),
                      userId,
                      label: form.label,
                      fullName: form.fullName,
                      phone: form.phone,
                      address: form.address,
                      city: form.city,
                      insideDhaka: form.insideDhaka,
                      isDefault: form.isDefault,
                    },
                  }),
                "ঠিকানা সংরক্ষণ হয়েছে।",
              ).then(() =>
                setForm({ id: "", label: "বাসা", fullName: form.fullName, phone: form.phone, address: "", city: "", insideDhaka: true, isDefault: false }),
              )
            }
          >
            {form.id ? "ঠিকানা সেভ করুন" : "ঠিকানা যোগ করুন"}
          </button>
          {form.id && (
            <button className={smallBtn} onClick={() => setForm({ ...form, id: "", address: "" })}>
              বাতিল
            </button>
          )}
          {!userId && <span className="text-sm text-muted-foreground">আগে উপরে ইউজার বেছে নিন।</span>}
        </div>
      </div>

      <Section title={`ঠিকানা (${addresses.length})`}>
        <Table
          head={["ইউজার", "লেবেল", "নাম / মোবাইল", "ঠিকানা", "অ্যাকশন"]}
          rows={addresses.map((a) => [
            userName(a.user_id),
            `${a.label}${a.is_default ? " · default" : ""}`,
            `${a.full_name} · ${a.phone}`,
            `${a.address}${a.city ? ", " + a.city : ""} (${a.is_inside_dhaka ? "ঢাকা" : "ঢাকার বাইরে"})`,
            <span className="flex flex-wrap gap-2">
              <button
                className={smallBtn}
                onClick={() => {
                  setUserId(a.user_id);
                  setForm({
                    id: a.id,
                    label: a.label,
                    fullName: a.full_name,
                    phone: a.phone,
                    address: a.address,
                    city: a.city,
                    insideDhaka: a.is_inside_dhaka,
                    isDefault: a.is_default,
                  });
                }}
              >
                edit
              </button>
              <button
                disabled={busy !== ""}
                className={dangerBtn}
                onClick={() => {
                  if (!confirmBn(`${userName(a.user_id)}-এর এই ঠিকানাটি মুছে ফেলবেন?`)) return;
                  run(a.id, () => deleteAddress({ data: { id: a.id } }), "ঠিকানা মোছা হয়েছে।");
                }}
              >
                মুছুন
              </button>
            </span>,
          ])}
        />
      </Section>

      <Section title={`Wishlist (${wishlists.length})`}>
        <Table
          head={["ইউজার", "পণ্য", "তারিখ", "অ্যাকশন"]}
          rows={wishlists.map((w) => [
            userName(w.user_id),
            productName(w.product_id),
            dateBn(w.created_at),
            <button
              disabled={busy !== ""}
              className={dangerBtn}
              onClick={() => {
                if (!confirmBn(`${userName(w.user_id)}-এর wishlist থেকে "${productName(w.product_id)}" মুছে ফেলবেন?`)) return;
                run(w.id, () => deleteWishlist({ data: { id: w.id } }), "Wishlist থেকে মোছা হয়েছে।");
              }}
            >
              মুছুন
            </button>,
          ])}
        />
      </Section>
    </div>
  );
}

/* ---------------- Withdrawals ---------------- */

function Withdrawals({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const process = useServerFn(processWithdrawal);
  const createWd = useServerFn(createWithdrawalAdmin);
  const updateWd = useServerFn(updateWithdrawalAdmin);
  const deleteWd = useServerFn(deleteWithdrawalAdmin);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState("");
  const [filter, setFilter] = useState("pending");
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ userId: "", amount: "", method: "bkash", accountNumber: "" });
  const [editId, setEditId] = useState("");
  const [editForm, setEditForm] = useState({ amount: "", method: "bkash", accountNumber: "" });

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
      <button onClick={() => setShowCreate(!showCreate)} className={`${primaryBtn} mb-3`}>
        {showCreate ? "ফর্ম বন্ধ করুন" : "+ ম্যানুয়াল উত্তোলন তৈরি"}
      </button>
      {ok && <p className="mb-2 text-sm text-accent">{ok}</p>}
      {showCreate && (
        <div className="mb-4 space-y-3 rounded-xl border border-line p-3.5 sm:p-4">
          <p className="text-sm text-muted-foreground">
            পেন্ডিং উত্তোলন তৈরি হবে — টাকাটা ওয়ালেটে আটকে (hold) থাকবে, অনুমোদন করলে কেটে যাবে।
            ব্যালেন্সের বেশি তৈরি করা যাবে না।
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-muted-foreground">
              ইউজার *
              <select className={`${inputCls} mt-1`} value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>
                <option value="">ইউজার বেছে নিন</option>
                {data.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name || "নামহীন"} · ব্যালেন্স {taka(u.wallet_balance)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-muted-foreground">
              পরিমাণ (৳) *
              <input className={`${inputCls} mt-1`} value={form.amount} inputMode="decimal" onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </label>
            <label className="text-sm text-muted-foreground">
              মাধ্যম *
              <select className={`${inputCls} mt-1`} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="rocket">Rocket</option>
              </select>
            </label>
            <label className="text-sm text-muted-foreground">
              অ্যাকাউন্ট নম্বর *
              <input className={`${inputCls} mt-1`} value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} placeholder="01XXXXXXXXX" />
            </label>
          </div>
          <button
            disabled={busy !== ""}
            className={primaryBtn}
            onClick={async () => {
              if (!confirmBn(`${taka(Number(form.amount) || 0)} টাকার ম্যানুয়াল উত্তোলন (পেন্ডিং) তৈরি করবেন?`)) return;
              setBusy("create");
              setErr("");
              setOk("");
              try {
                await createWd({
                  data: {
                    userId: form.userId,
                    amount: Number(form.amount),
                    method: form.method,
                    accountNumber: form.accountNumber,
                  },
                });
                setOk("ম্যানুয়াল উত্তোলন তৈরি হয়েছে (পেন্ডিং)। অনুমোদন করলে ওয়ালেট থেকে কাটবে।");
                setShowCreate(false);
                setForm({ userId: "", amount: "", method: "bkash", accountNumber: "" });
                await qc.invalidateQueries({ queryKey: ["admin"] });
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : "উত্তোলন তৈরি করা যায়নি");
              } finally {
                setBusy("");
              }
            }}
          >
            {busy === "create" ? "তৈরি হচ্ছে..." : "উত্তোলন তৈরি করুন"}
          </button>
        </div>
      )}
      {editId && (
        <div className="mb-4 space-y-3 rounded-xl border border-line p-3.5 sm:p-4">
          <p className="font-display uppercase text-muted-foreground">পেন্ডিং উত্তোলন edit</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm text-muted-foreground">
              পরিমাণ (৳)
              <input className={`${inputCls} mt-1`} value={editForm.amount} inputMode="decimal" onChange={(e) => setEditForm({ ...editForm, amount: e.target.value })} />
            </label>
            <label className="text-sm text-muted-foreground">
              মাধ্যম
              <select className={`${inputCls} mt-1`} value={editForm.method} onChange={(e) => setEditForm({ ...editForm, method: e.target.value })}>
                <option value="bkash">bKash</option>
                <option value="nagad">Nagad</option>
                <option value="rocket">Rocket</option>
              </select>
            </label>
            <label className="text-sm text-muted-foreground">
              অ্যাকাউন্ট নম্বর
              <input className={`${inputCls} mt-1`} value={editForm.accountNumber} onChange={(e) => setEditForm({ ...editForm, accountNumber: e.target.value })} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              disabled={busy !== ""}
              className={smallBtn}
              onClick={async () => {
                setBusy(editId);
                setErr("");
                setOk("");
                try {
                  await updateWd({
                    data: {
                      id: editId,
                      amount: Number(editForm.amount),
                      method: editForm.method,
                      accountNumber: editForm.accountNumber,
                    },
                  });
                  setOk("উত্তোলন edit হয়েছে।");
                  setEditId("");
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "edit করা যায়নি");
                } finally {
                  setBusy("");
                }
              }}
            >
              সেভ করুন
            </button>
            <button className={smallBtn} onClick={() => setEditId("")}>
              বাতিল
            </button>
          </div>
        </div>
      )}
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
              <button
                disabled={busy === w.id}
                onClick={() => {
                  setEditId(w.id);
                  setEditForm({ amount: String(w.amount), method: w.method, accountNumber: w.account_number });
                }}
                className="min-h-11 px-2 text-sm text-foreground disabled:opacity-40"
              >
                edit
              </button>
              <button
                disabled={busy === w.id}
                onClick={async () => {
                  if (
                    !confirmBn(
                      `${userName(w.user_id)}-এর ${taka(w.amount)} পেন্ডিং উত্তোলনটি মুছে ফেলবেন?\nটাকা ওয়ালেটেই থেকে যাবে (hold ছেড়ে যাবে)।`,
                    )
                  )
                    return;
                  setBusy(w.id);
                  setErr("");
                  setOk("");
                  try {
                    await deleteWd({ data: { id: w.id } });
                    setOk("পেন্ডিং উত্তোলন মোছা হয়েছে।");
                    await qc.invalidateQueries({ queryKey: ["admin"] });
                  } catch (e2) {
                    setErr(e2 instanceof Error ? e2.message : "মোছা যায়নি");
                  } finally {
                    setBusy("");
                  }
                }}
                className="min-h-11 px-2 text-sm text-destructive disabled:opacity-40"
              >
                মুছুন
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


/* ---------------- Wallet transactions ---------------- */

function Transactions({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const adjust = useServerFn(adjustWallet);
  const saveNote = useServerFn(updateWalletTxNote);
  const voidTx = useServerFn(voidWalletTx);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [page, setPage] = useState(0);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ userId: "", amount: "", description: "" });
  const [editId, setEditId] = useState("");
  const [editNote, setEditNote] = useState("");
  const [voidId, setVoidId] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const perPage = 25;
  const userName = (id: string) => data.users.find((u) => u.id === id)?.full_name || "—";
  const voidedIds = new Set(
    data.transactions.map((t) => t.reverses_transaction_id).filter(Boolean) as string[],
  );

  const filtered = data.transactions.filter((t) => {
    if (kind !== "all" && t.kind !== kind) return false;
    const needle = q.trim().toLowerCase();
    if (!needle) return true;
    return `${userName(t.user_id)} ${t.description} ${t.kind}`.toLowerCase().includes(needle);
  });
  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const view = filtered.slice(page * perPage, page * perPage + perPage);

  async function run(key: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusy(key);
    setErr("");
    setOk("");
    try {
      await fn();
      setOk(okMsg);
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "কাজটি করা যায়নি");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5">
      <Section title="ম্যানুয়াল কমিশন / ওয়ালেট টাকা দিন">
        <p className="mb-3 text-sm text-muted-foreground">
          মালিক চাইলে যেকোনো ইউজারকে এখান থেকে সরাসরি কমিশন/টাকা দিতে পারবেন (যেমন single পণ্যের জন্য)। যোগ করতে ধনাত্মক, কাটতে ঋণাত্মক পরিমাণ দিন। ব্যালেন্স ও লেজার একসঙ্গে মিলবে, ইউজার নোটিফিকেশন পাবেন।
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm text-muted-foreground">
            ইউজার *
            <select className={`${inputCls} mt-1`} value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>
              <option value="">ইউজার বেছে নিন</option>
              {data.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name || "নামহীন"} · ব্যালেন্স {taka(u.wallet_balance)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-muted-foreground">
            পরিমাণ (৳, ±) *
            <input className={`${inputCls} mt-1`} value={form.amount} inputMode="decimal" placeholder="যেমন ২০০ বা -২০০" onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          </label>
          <label className="text-sm text-muted-foreground lg:col-span-2">
            কারণ / বিবরণ *
            <input className={`${inputCls} mt-1`} value={form.description} placeholder="যেমন: ম্যানুয়াল কমিশন" onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
        </div>
        <button
          disabled={busy !== ""}
          className={`${primaryBtn} mt-3`}
          onClick={() => {
            const amt = Number(form.amount);
            if (!confirmBn(`${userName(form.userId)}-এর ওয়ালেটে ${amt > 0 ? taka(amt) + " যোগ" : taka(-amt) + " কেটে নেওয়া"} হবে। নিশ্চিত?`)) return;
            run(
              "create",
              () => adjust({ data: { userId: form.userId, amount: amt, description: form.description } }),
              "লেনদেন যোগ হয়েছে।",
            ).then(() => setForm({ userId: "", amount: "", description: "" }));
          }}
        >
          {busy === "create" ? "যোগ হচ্ছে..." : "লেনদেন যোগ করুন"}
        </button>
      </Section>

      <Section
        title={`ওয়ালেট লেনদেন (${filtered.length})`}
        action={
          <CsvButton
            filename="wallet-transactions.csv"
            rows={filtered.map((t) => ({
              তারিখ: dateTimeBn(t.created_at),
              ইউজার: userName(t.user_id),
              ধরন: TX_KIND_BN[t.kind] ?? t.kind,
              লেভেল: t.level ?? "",
              পরিমাণ: t.amount,
              বিবরণ: t.description,
            }))}
          />
        }
      >
        <div className="mb-3 grid gap-2 sm:grid-cols-2">
          <input
            className={inputCls}
            placeholder="ইউজার / বিবরণ খুঁজুন"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
          />
          <select
            className={inputCls}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">সব ধরন</option>
            {Object.entries(TX_KIND_BN).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {err && <p className="mb-2 text-sm text-destructive">{err}</p>}
        {ok && <p className="mb-2 text-sm text-accent">{ok}</p>}
        <p className="mb-3 text-xs text-muted-foreground">
          লেনদেন মোছা হয় না — ভুল ম্যানুয়াল সমন্বয় "বাতিল (void)" করলে বিপরীত এন্ট্রি যাবে ও ব্যালেন্স মিলবে।
          কমিশন/ক্যাশব্যাক বাতিল করতে সংশ্লিষ্ট অর্ডার বাতিল করুন।
        </p>
        <Table
          head={["তারিখ", "ইউজার", "ধরন", "পরিমাণ", "বিবরণ", "অ্যাকশন"]}
          rows={view.map((t) => [
            dateTimeBn(t.created_at),
            userName(t.user_id),
            <span>
              {TX_KIND_BN[t.kind] ?? t.kind}
              {t.level ? ` · লেভেল ${t.level}` : ""}
              {voidedIds.has(t.id) && <span className="block text-xs text-destructive">বাতিল হয়েছে</span>}
              {t.reverses_transaction_id && <span className="block text-xs text-accent">void এন্ট্রি</span>}
            </span>,
            <span className={Number(t.amount) < 0 ? "text-destructive" : "text-accent"}>{taka(t.amount)}</span>,
            editId === t.id ? (
              <span className="flex flex-wrap gap-2">
                <input className={`${inputCls} min-w-0 flex-1`} value={editNote} onChange={(e) => setEditNote(e.target.value)} />
                <button
                  disabled={busy !== ""}
                  className={smallBtn}
                  onClick={() =>
                    run(t.id, () => saveNote({ data: { id: t.id, description: editNote } }), "বিবরণ সংরক্ষণ হয়েছে।").then(
                      () => setEditId(""),
                    )
                  }
                >
                  সেভ
                </button>
                <button className={smallBtn} onClick={() => setEditId("")}>
                  বাতিল
                </button>
              </span>
            ) : (
              t.description
            ),
            <span className="flex flex-wrap gap-2">
              <button
                className={smallBtn}
                onClick={() => {
                  setEditId(t.id);
                  setEditNote(t.description);
                }}
              >
                বিবরণ edit
              </button>
              {t.kind === "adjustment" && !t.reverses_transaction_id && !voidedIds.has(t.id) && (
                <button
                  className={dangerBtn}
                  onClick={() => {
                    setVoidId(voidId === t.id ? "" : t.id);
                    setVoidReason("");
                  }}
                >
                  বাতিল (void)
                </button>
              )}
              {voidId === t.id && (
                <span className="flex w-full flex-wrap gap-2">
                  <input
                    className={`${inputCls} min-w-0 flex-1`}
                    placeholder="বাতিলের কারণ লিখুন *"
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                  />
                  <button
                    disabled={busy !== ""}
                    className={dangerBtn}
                    onClick={() => {
                      if (!confirmBn(`${userName(t.user_id)}-এর ${taka(t.amount)} লেনদেনটি বাতিল করবেন?\nবিপরীত এন্ট্রি যাবে ও ব্যালেন্স মিলিয়ে দেওয়া হবে।`)) return;
                      run(t.id, () => voidTx({ data: { id: t.id, reason: voidReason } }), "লেনদেন বাতিল হয়েছে — বিপরীত এন্ট্রি গেছে।").then(
                        () => setVoidId(""),
                      );
                    }}
                  >
                    নিশ্চিত বাতিল
                  </button>
                </span>
              )}
            </span>,
          ])}
        />
        {pages > 1 && (
          <div className="mt-3 flex items-center gap-2 text-xs">
            <button disabled={page === 0} onClick={() => setPage(page - 1)} className="min-h-11 border border-line px-3 py-1 disabled:opacity-40">
              ← আগের
            </button>
            <span className="text-muted-foreground">
              {page + 1} / {pages}
            </span>
            <button disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="min-h-11 border border-line px-3 py-1 disabled:opacity-40">
              পরের →
            </button>
          </div>
        )}
      </Section>
    </div>
  );
}

/* ---------------- Reviews ---------------- */

function Reviews({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const save = useServerFn(saveReviewAdmin);
  const remove = useServerFn(deleteReviewAdmin);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ id: "", userId: "", productId: "", reviewerName: "", rating: "5", comment: "" });
  const userName = (id: string) => data.users.find((u) => u.id === id)?.full_name || "—";
  const productName = (id: string) => data.products.find((x) => x.id === id)?.name || "—";
  const filtered = data.reviews.filter((r) =>
    `${r.reviewer_name} ${r.comment} ${productName(r.product_id)} ${userName(r.user_id)}`
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );

  async function run(key: string, fn: () => Promise<unknown>, okMsg: string) {
    setBusy(key);
    setErr("");
    setOk("");
    try {
      await fn();
      setOk(okMsg);
      await qc.invalidateQueries({ queryKey: ["admin"] });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "কাজটি করা যায়নি");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5">
      <Section title={form.id ? "রিভিউ edit" : "নতুন রিভিউ যোগ"}>
        <div className="grid gap-3 sm:grid-cols-2">
          {!form.id && (
            <>
              <label className="text-sm text-muted-foreground">
                ইউজার *
                <select className={`${inputCls} mt-1`} value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })}>
                  <option value="">ইউজার বেছে নিন</option>
                  {data.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name || "নামহীন"} · {u.phone}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-muted-foreground">
                পণ্য *
                <select className={`${inputCls} mt-1`} value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>
                  <option value="">পণ্য বেছে নিন</option>
                  {data.products.map((prod) => (
                    <option key={prod.id} value={prod.id}>
                      {prod.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label className="text-sm text-muted-foreground">
            রিভিউয়ারের নাম
            <input className={`${inputCls} mt-1`} value={form.reviewerName} onChange={(e) => setForm({ ...form, reviewerName: e.target.value })} />
          </label>
          <label className="text-sm text-muted-foreground">
            রেটিং (১-৫)
            <select className={`${inputCls} mt-1`} value={form.rating} onChange={(e) => setForm({ ...form, rating: e.target.value })}>
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} ★
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-muted-foreground sm:col-span-2">
            মন্তব্য
            <textarea className={`${inputCls} mt-1`} rows={3} value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} />
          </label>
        </div>
        {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
        {ok && <p className="mt-2 text-sm text-accent">{ok}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            disabled={busy !== ""}
            className={primaryBtn}
            onClick={() =>
              run(
                "save",
                () =>
                  save({
                    data: {
                      ...(form.id ? { id: form.id } : { userId: form.userId, productId: form.productId }),
                      reviewerName: form.reviewerName,
                      rating: Number(form.rating),
                      comment: form.comment,
                    },
                  }),
                "রিভিউ সংরক্ষণ হয়েছে।",
              ).then(() => setForm({ id: "", userId: "", productId: "", reviewerName: "", rating: "5", comment: "" }))
            }
          >
            {form.id ? "রিভিউ সেভ করুন" : "রিভিউ যোগ করুন"}
          </button>
          {form.id && (
            <button className={smallBtn} onClick={() => setForm({ id: "", userId: "", productId: "", reviewerName: "", rating: "5", comment: "" })}>
              বাতিল
            </button>
          )}
        </div>
      </Section>

      <Section title={`রিভিউ (${filtered.length})`}>
        <input
          className={`${inputCls} mb-3`}
          placeholder="নাম / মন্তব্য / পণ্য খুঁজুন"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Table
          head={["তারিখ", "পণ্য", "রেটিং", "রিভিউয়ার", "মন্তব্য", "অ্যাকশন"]}
          rows={filtered.map((r) => [
            dateBn(r.created_at),
            productName(r.product_id),
            `${r.rating} ★`,
            r.reviewer_name || userName(r.user_id),
            r.comment,
            <span className="flex flex-wrap gap-2">
              <button
                className={smallBtn}
                onClick={() =>
                  setForm({
                    id: r.id,
                    userId: r.user_id,
                    productId: r.product_id,
                    reviewerName: r.reviewer_name,
                    rating: String(r.rating),
                    comment: r.comment,
                  })
                }
              >
                edit
              </button>
              <button
                disabled={busy !== ""}
                className={dangerBtn}
                onClick={() => {
                  if (!confirmBn(`"${productName(r.product_id)}" পণ্যের এই রিভিউটি মুছে ফেলবেন?`)) return;
                  run(r.id, () => remove({ data: { id: r.id } }), "রিভিউ মোছা হয়েছে।");
                }}
              >
                মুছুন
              </button>
            </span>,
          ])}
        />
      </Section>
    </div>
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
  const qc = useQueryClient();
  const send = useServerFn(sendNotification);
  const updateNotif = useServerFn(updateNotification);
  const deleteNotif = useServerFn(deleteNotification);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [userId, setUserId] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [editId, setEditId] = useState("");
  const [editForm, setEditForm] = useState({ title: "", body: "", link: "" });
  const [rowBusy, setRowBusy] = useState("");
  const userName = (id: string) => data.users.find((u) => u.id === id)?.full_name || "—";
  const list = data.notifications.filter((n) =>
    `${n.title} ${n.body} ${userName(n.user_id)}`.toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <div className="space-y-5">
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
            const res = await send({ data: { title, body, link, ...(userId ? { userId } : {}) } });
            setMsg(`${res.sent} জনকে পাঠানো হয়েছে।`);
            setTitle("");
            setBody("");
            setLink("");
            await qc.invalidateQueries({ queryKey: ["admin"] });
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
        <input
          className={inputCls}
          placeholder="লিংক (ঐচ্ছিক, যেমন /dashboard)"
          value={link}
          onChange={(e) => setLink(e.target.value)}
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

    <Section title={`পাঠানো নোটিফিকেশন (${list.length})`}>
      <input
        className={`${inputCls} mb-3`}
        placeholder="শিরোনাম / বার্তা / ইউজার খুঁজুন"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {editId && (
        <div className="mb-4 space-y-3 rounded-xl border border-line p-3.5 sm:p-4">
          <p className="font-display uppercase text-muted-foreground">নোটিফিকেশন edit</p>
          <input className={inputCls} placeholder="শিরোনাম" value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} />
          <textarea className={inputCls} rows={3} placeholder="বার্তা" value={editForm.body} onChange={(e) => setEditForm({ ...editForm, body: e.target.value })} />
          <input className={inputCls} placeholder="লিংক (যেমন /dashboard)" value={editForm.link} onChange={(e) => setEditForm({ ...editForm, link: e.target.value })} />
          <div className="flex flex-wrap gap-2">
            <button
              disabled={rowBusy !== ""}
              className={smallBtn}
              onClick={async () => {
                setRowBusy(editId);
                setErr("");
                try {
                  await updateNotif({ data: { id: editId, ...editForm } });
                  setMsg("নোটিফিকেশন সংরক্ষণ হয়েছে।");
                  setEditId("");
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "edit করা যায়নি");
                } finally {
                  setRowBusy("");
                }
              }}
            >
              সেভ করুন
            </button>
            <button className={smallBtn} onClick={() => setEditId("")}>
              বাতিল
            </button>
          </div>
        </div>
      )}
      <Table
        head={["তারিখ", "ইউজার", "শিরোনাম", "বার্তা", "অ্যাকশন"]}
        rows={list.slice(0, 100).map((n) => [
          dateTimeBn(n.created_at),
          userName(n.user_id),
          <span>
            {n.title}
            {n.read_at ? <span className="block text-xs text-accent">পড়া হয়েছে</span> : <span className="block text-xs text-muted-foreground">পড়া হয়নি</span>}
          </span>,
          <span>
            {n.body}
            {n.link && <span className="block text-xs text-muted-foreground">{n.link}</span>}
          </span>,
          <span className="flex flex-wrap gap-2">
            <button
              className={smallBtn}
              onClick={() => {
                setEditId(n.id);
                setEditForm({ title: n.title, body: n.body, link: n.link });
              }}
            >
              edit
            </button>
            <button
              disabled={rowBusy !== ""}
              className={dangerBtn}
              onClick={async () => {
                if (!confirmBn(`"${n.title}" নোটিফিকেশনটি মুছে ফেলবেন?`)) return;
                setRowBusy(n.id);
                setErr("");
                try {
                  await deleteNotif({ data: { id: n.id } });
                  setMsg("নোটিফিকেশন মোছা হয়েছে।");
                  await qc.invalidateQueries({ queryKey: ["admin"] });
                } catch (e2) {
                  setErr(e2 instanceof Error ? e2.message : "মোছা যায়নি");
                } finally {
                  setRowBusy("");
                }
              }}
            >
              মুছুন
            </button>
          </span>,
        ])}
      />
      {list.length > 100 && (
        <p className="mt-2 text-xs text-muted-foreground">সাম্প্রতিক ১০০টি দেখাচ্ছে — খুঁজে নির্দিষ্টটি বের করুন।</p>
      )}
    </Section>
    </div>
  );
}

/* ---------------- Rules ---------------- */

function Rules() {
  const qc = useQueryClient();
  const fetchSettings = useServerFn(getCommissionSettings);
  const update = useServerFn(updateCommissionSettings);
  const resetRules = useServerFn(resetCommissionSettings);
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
              {f.hint && <span className="mt-1 block text-xs text-muted-foreground">{f.hint}</span>}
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
                ছাড়ের পর package-এর পরিশোধিত মূল্য উপরের সীমার (default ৳৩৪০) কম হলে — যেমন 100% coupon-এ ফ্রি package — কোনো কমিশন যাবে না, তবে ক্রেতার অ্যাকাউন্ট অ্যাক্টিভ হবে।
              </span>
              <span className="mt-1 block">
                কমিশন শুধুমাত্র package পণ্যে হবে — single পণ্যের অর্ডারে কমিশন ৳০। Package+single মিশ্র অর্ডারে কমিশন একবারই যাবে। কোন পণ্যে কমিশন হবে তা পণ্য এডিটের “কমিশন হবে (package)” চিহ্ন থেকে বদলানো যায়।
              </span>
            </p>
          );
        })()}
        {err && <p className="text-sm text-destructive">{err}</p>}
        {msg && <p className="text-sm text-accent">{msg}</p>}
        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy}
            className="clip-diag min-h-11 w-full bg-brand px-6 py-2.5 font-display font-bold text-primary-foreground disabled:opacity-40 sm:w-auto"
          >
            {busy ? "সংরক্ষণ হচ্ছে..." : "সংরক্ষণ করুন"}
          </button>
          <button
            type="button"
            disabled={busy}
            className={dangerBtn}
            onClick={async () => {
              if (
                !confirmBn(
                  "সব নিয়ম মালিকের default-এ ফিরিয়ে নেবেন?\nকমিশন ১০০/৮০/৫০/২০/২০/২০/২০/৩০ = মোট ৳৩৪০, ক্যাশব্যাক ০, ডেলিভারি ৬০/১২০, সর্বনিম্ন উত্তোলন ১০০।",
                )
              )
                return;
              setBusy(true);
              setMsg("");
              setErr("");
              try {
                await resetRules();
                setForm(null);
                setMsg("নিয়ম default-এ ফিরিয়ে আনা হয়েছে (মোট কমিশন ৳৩৪০)।");
                await qc.invalidateQueries({ queryKey: ["commission-admin"] });
                await qc.invalidateQueries({ queryKey: ["commission-settings"] });
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : "default-এ ফেরানো যায়নি");
              } finally {
                setBusy(false);
              }
            }}
          >
            Default-এ ফেরান (৳৩৪০ নিয়ম)
          </button>
        </div>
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
  const resetSite = useServerFn(resetSiteSettings);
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
              <span className="relative shrink-0">
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={t.label}
                  className="peer sr-only"
                  checked={values[t.key] === "1"}
                  onChange={(e) => setForm({ ...values, [t.key]: e.target.checked ? "1" : "0" })}
                />
                <span aria-hidden="true" className="toggle-track block h-8 w-14 rounded-full bg-muted peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand" />
                <span aria-hidden="true" style={{ "--knob-x": values[t.key] === "1" ? "1.5rem" : "0rem" } as React.CSSProperties} className="toggle-knob pointer-events-none absolute left-1 top-1 block h-6 w-6 rounded-full bg-white shadow" />
              </span>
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
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} className="clip-diag min-h-11 w-full bg-brand px-5 py-2 font-display text-sm font-bold text-primary-foreground disabled:opacity-40 sm:w-auto">
            {busy ? "সেভ হচ্ছে..." : "সেটিংস সেভ করুন"}
          </button>
          <button
            type="button"
            disabled={busy}
            className={dangerBtn}
            onClick={async () => {
              if (
                !confirmBn(
                  "সব সাইট সেটিংস default-এ ফিরিয়ে নেবেন?\nSplash ও hero বন্ধ, বাকি section চালু, light theme — শিরোনামগুলোও default লেখায় ফিরবে।",
                )
              )
                return;
              setBusy(true); setMsg(""); setErr("");
              try {
                await resetSite();
                setForm(null);
                setMsg("সেটিংস default-এ ফিরিয়ে আনা হয়েছে।");
                await qc.invalidateQueries({ queryKey: ["site-settings"] });
              } catch (e2) {
                setErr(e2 instanceof Error ? e2.message : "default-এ ফেরানো যায়নি");
              } finally { setBusy(false); }
            }}
          >
            সব default-এ ফেরান
          </button>
        </div>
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


/* ---------------- Courier / COD reconciliation ---------------- */

function Courier({ data }: { data: AdminData }) {
  const qc = useQueryClient();
  const save = useServerFn(updateOrderCourier);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState("");
  const [forms, setForms] = useState<Record<string, { courierName: string; courierTracking: string; codCollected: string; codReceived: string; codNote: string }>>({});
  const isStaff = data.actorRole === "staff";
  const rows = data.orders.filter((o) => ["shipped", "delivered"].includes(o.status));
  const delivered = rows.filter((o) => o.status === "delivered");
  const sum = (f: (o: (typeof rows)[number]) => number) => delivered.reduce((a, o) => a + f(o), 0);
  const expected = sum((o) => Number(o.total));
  const collected = sum((o) => Number(o.cod_collected ?? 0));
  const received = sum((o) => Number(o.cod_received ?? 0));
  const filtered = rows.filter((o) => {
    const needle = q.trim().toLowerCase();
    if (!needle) return true;
    return `${o.customer_name} ${o.phone} ${o.courier_name} ${o.courier_tracking} ${o.id}`.toLowerCase().includes(needle);
  });
  const formOf = (o: (typeof rows)[number]) =>
    forms[o.id] ?? {
      courierName: o.courier_name ?? "",
      courierTracking: o.courier_tracking ?? "",
      codCollected: o.cod_collected === null || o.cod_collected === undefined ? "" : String(o.cod_collected),
      codReceived: o.cod_received === null || o.cod_received === undefined ? "" : String(o.cod_received),
      codNote: o.cod_note ?? "",
    };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card label="ডেলিভারি হওয়া অর্ডারের মোট" value={taka(expected)} hint={`${delivered.length}টি অর্ডার`} />
        <Card label="Courier ক্রেতার কাছ থেকে তুলেছে" value={taka(collected)} />
        <Card label="Courier থেকে টাকা পেয়েছি" value={taka(received)} />
        <Card label="Courier-এর কাছে বাকি" value={taka(Math.max(collected - received, 0))} hint={expected > collected ? `আরও ${taka(expected - collected)} তোলা/লেখা বাকি` : ""} />
      </div>
      <Section title={`কুরিয়ার / COD মেলানো (${filtered.length})`}>
        <p className="mb-3 text-sm text-muted-foreground">
          প্রতিটি shipped/delivered অর্ডারে courier-এর নাম, tracking নম্বর আর courier ক্রেতার কাছ থেকে কত তুলেছে লিখুন।
          {isStaff ? " Courier থেকে টাকা পাওয়ার হিসাব Admin বসাবেন।" : " টাকা হাতে পেলে “পেয়েছি” ঘরে বসান — বাকি হিসাব উপরে নিজে মিলবে।"}
        </p>
        <input className={`${inputCls} mb-3`} placeholder="নাম / মোবাইল / courier / tracking খুঁজুন" value={q} onChange={(e) => setQ(e.target.value)} />
        {err && <p className="mb-2 text-sm text-destructive">{err}</p>}
        {ok && <p className="mb-2 text-sm text-accent">{ok}</p>}
        {filtered.length === 0 && <p className="text-sm text-muted-foreground">এখনো shipped/delivered অর্ডার নেই।</p>}
        <div className="space-y-3">
          {filtered.map((o) => {
            const f = formOf(o);
            const set = (patch: Partial<typeof f>) => setForms({ ...forms, [o.id]: { ...f, ...patch } });
            const short = Number(o.total) - Number(o.cod_collected ?? 0);
            return (
              <div key={o.id} className="rounded-xl border border-line p-3">
                <p className="text-sm text-foreground">
                  <span className="font-semibold">{o.customer_name}</span> · {o.phone} · {ORDER_STATUS_BN[o.status] ?? o.status} · মোট {taka(o.total)}
                  {o.status === "delivered" && short > 0 && <span className="text-destructive"> · তোলা বাকি/কম {taka(short)}</span>}
                  {o.cod_received_at && <span className="text-accent"> · টাকা পাওয়া গেছে {dateBn(o.cod_received_at)}</span>}
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  <input className={inputCls} placeholder="Courier-এর নাম" value={f.courierName} onChange={(e) => set({ courierName: e.target.value })} />
                  <input className={inputCls} placeholder="Tracking নম্বর" value={f.courierTracking} onChange={(e) => set({ courierTracking: e.target.value })} />
                  <input className={inputCls} placeholder="ক্রেতার কাছ থেকে তুলেছে (৳)" inputMode="decimal" value={f.codCollected} onChange={(e) => set({ codCollected: e.target.value })} />
                  <input className={inputCls} placeholder={isStaff ? "পেয়েছি (Admin বসাবেন)" : "Courier থেকে পেয়েছি (৳)"} inputMode="decimal" disabled={isStaff} value={f.codReceived} onChange={(e) => set({ codReceived: e.target.value })} />
                  <input className={inputCls} placeholder="নোট" value={f.codNote} onChange={(e) => set({ codNote: e.target.value })} />
                </div>
                <button
                  disabled={busy === o.id}
                  className={`${smallBtn} mt-2`}
                  onClick={async () => {
                    setBusy(o.id); setErr(""); setOk("");
                    try {
                      await save({ data: {
                        orderId: o.id,
                        courierName: f.courierName,
                        courierTracking: f.courierTracking,
                        codCollected: f.codCollected === "" ? null : Number(f.codCollected),
                        codReceived: f.codReceived === "" ? null : Number(f.codReceived),
                        codNote: f.codNote,
                      } });
                      setOk("Courier/COD তথ্য সংরক্ষণ হয়েছে।");
                      await qc.invalidateQueries({ queryKey: ["admin"] });
                    } catch (e2) {
                      setErr(e2 instanceof Error ? e2.message : "সংরক্ষণ করা যায়নি");
                    } finally { setBusy(""); }
                  }}
                >
                  {busy === o.id ? "সংরক্ষণ হচ্ছে..." : "সংরক্ষণ করুন"}
                </button>
              </div>
            );
          })}
        </div>
      </Section>
    </div>
  );
}

/* ---------------- Admin audit log ---------------- */

function AuditLog({ data }: { data: AdminData }) {
  const [q, setQ] = useState("");
  const rows = (data.auditLog ?? []).filter((r) => {
    const needle = q.trim().toLowerCase();
    if (!needle) return true;
    return `${r.actor_email} ${r.action} ${r.entity} ${r.detail}`.toLowerCase().includes(needle);
  });
  return (
    <Section title={`অডিট লগ — কে কী করেছেন (${rows.length})`}>
      <p className="mb-3 text-sm text-muted-foreground">
        প্যানেলের গুরুত্বপূর্ণ কাজ (অর্ডার স্ট্যাটাস, টাকা, role, settings, courier) এখানে সময়সহ লেখা থাকে। শুধু Admin দেখতে পারেন।
      </p>
      <input className={`${inputCls} mb-3`} placeholder="ইমেইল / কাজ খুঁজুন" value={q} onChange={(e) => setQ(e.target.value)} />
      {rows.length === 0 && <p className="text-sm text-muted-foreground">এখনো কোনো লগ নেই।</p>}
      <Table
        head={["সময়", "কে", "কাজ", "বিস্তারিত"]}
        rows={rows.map((r) => [
          dateTimeBn(r.created_at),
          <span>{r.actor_email || "—"}{r.actor_role && <span className="block text-xs text-muted-foreground">{r.actor_role}</span>}</span>,
          r.action,
          <span className="break-words">{r.detail || r.entity}</span>,
        ])}
      />
    </Section>
  );
}
