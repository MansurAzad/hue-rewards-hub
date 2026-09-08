import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Header, Footer } from "@/components/Header";
import {
  getAdminData,
  getCommissionSettings,
  updateCommissionSettings,
  saveProduct,
  deleteProduct,
  updateOrderStatus,
  processWithdrawal,
} from "@/lib/admin.functions";
import { taka } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "অ্যাডমিন প্যানেল — BoltBasket" },
      { name: "description", content: "পণ্য, অর্ডার, ইউজার, রেফারেল ও উত্তোলন ম্যানেজ করুন।" },
      { property: "og:title", content: "অ্যাডমিন প্যানেল — BoltBasket" },
      { property: "og:description", content: "পণ্য, অর্ডার, ইউজার, রেফারেল ও উত্তোলন ম্যানেজ করুন।" },
    ],
  }),
  component: AdminPage,
});

const STATUS_BN: Record<string, string> = {
  pending: "পেন্ডিং",
  shipped: "পাঠানো হয়েছে",
  delivered: "ডেলিভারি হয়েছে",
  cancelled: "বাতিল",
  approved: "অনুমোদিত",
  rejected: "বাতিল",
};

type Tab = "rules" | "products" | "orders" | "users" | "withdrawals";

function AdminPage() {
  const fetchAdmin = useServerFn(getAdminData);
  const { data, isLoading, error } = useQuery({ queryKey: ["admin"], queryFn: () => fetchAdmin() });

  const [tab, setTab] = useState<Tab>("rules");

  if (isLoading) {
    return (
      <div className="min-h-screen bg-ink">
        <Header />
        <main className="mx-auto max-w-7xl px-5 py-10">
          <p className="text-muted-foreground">লোড হচ্ছে...</p>
        </main>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-ink">
        <Header />
        <main className="mx-auto max-w-7xl px-5 py-10">
          <div className="panel-card p-6 text-center">
            <p className="text-destructive">{error instanceof Error ? error.message : "অ্যাক্সেস সম্ভব হয়নি"}</p>
            <Link to="/dashboard" className="mt-4 inline-block text-sm text-brand">
              ড্যাশবোর্ডে ফিরে যান
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-7xl space-y-6 px-5 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="-skew-x-3 font-display text-3xl uppercase text-foreground">
            অ্যাডমিন <span className="text-brand">/</span>
          </h1>
          <Link to="/dashboard" className="text-sm text-brand">
            ← ড্যাশবোর্ড
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <TabButton active={tab === "rules"} onClick={() => setTab("rules")}>
            রেফারেল নিয়ম
          </TabButton>
          <TabButton active={tab === "products"} onClick={() => setTab("products")}>
            পণ্য ({data.products.length})
          </TabButton>
          <TabButton active={tab === "orders"} onClick={() => setTab("orders")}>
            অর্ডার ({data.orders.length})
          </TabButton>
          <TabButton active={tab === "users"} onClick={() => setTab("users")}>
            ইউজার ({data.users.length})
          </TabButton>
          <TabButton active={tab === "withdrawals"} onClick={() => setTab("withdrawals")}>
            উত্তোলন ({data.withdrawals.filter((w) => w.status === "pending").length})
          </TabButton>
        </div>

        {tab === "rules" && <RulesTab />}
        {tab === "products" && <ProductsTab products={data.products} />}
        {tab === "orders" && <OrdersTab orders={data.orders} />}
        {tab === "users" && <UsersTab users={data.users} transactions={data.transactions} />}
        {tab === "withdrawals" && <WithdrawalsTab withdrawals={data.withdrawals} />}
      </main>
      <Footer />
    </div>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`border px-3 py-2 text-xs font-display uppercase tracking-wide ${
        active ? "border-brand bg-brand text-primary-foreground" : "border-line text-muted-foreground hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

const RULE_FIELDS: { key: string; label: string; hint: string }[] = [
  { key: "self_cashback", label: "নিজের কেনাকাটা ক্যাশব্যাক (৳)", hint: "প্রথম ডেলিভারিতে ক্রেতার ওয়ালেটে যোগ হয়" },
  { key: "level1_percent", label: "লেভেল ১ বোনাস (%)", hint: "সরাসরি রেফারেলের কেনাকাটার মোট মূল্যের শতকরা" },
  { key: "level2_fixed", label: "লেভেল ২ ফিক্সড বোনাস (৳)", hint: "" },
  { key: "level3_fixed", label: "লেভেল ৩ ফিক্সড বোনাস (৳)", hint: "" },
  { key: "level4_fixed", label: "লেভেল ৪ ফিক্সড বোনাস (৳)", hint: "" },
  { key: "level5_fixed", label: "লেভেল ৫ ফিক্সড বোনাস (৳)", hint: "" },
  { key: "level6_fixed", label: "লেভেল ৬ ফিক্সড বোনাস (৳)", hint: "" },
  { key: "level7_fixed", label: "লেভেল ৭ ফিক্সড বোনাস (৳)", hint: "" },
  { key: "level8_fixed", label: "লেভেল ৮ ফিক্সড বোনাস (৳)", hint: "" },
  { key: "max_levels", label: "সর্বোচ্চ লেভেল", hint: "১ থেকে ১০ এর মধ্যে" },
  { key: "withdrawal_min", label: "সর্বনিম্ন উত্তোলন (৳)", hint: "বিকাশ/নগদ/রকেটে উত্তোলনের ন্যূনতম পরিমাণ" },
];

function RulesTab() {
  const fetchSettings = useServerFn(getCommissionSettings);
  const saveSettings = useServerFn(updateCommissionSettings);
  const qc = useQueryClient();
  const { data: settings, isLoading } = useQuery({ queryKey: ["commission-settings-admin"], queryFn: () => fetchSettings() });
  const [values, setValues] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  if (isLoading || !settings) return <p className="text-muted-foreground">সেটিংস লোড হচ্ছে...</p>;

  const current = { ...settings, ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)])) };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    setBusy(true);
    try {
      const payload = Object.fromEntries(RULE_FIELDS.map((f) => [f.key, Number(current[f.key])]));
      await saveSettings({ data: payload });
      await qc.invalidateQueries({ queryKey: ["commission-settings-admin"] });
      await qc.invalidateQueries({ queryKey: ["commission-settings"] });
      await qc.invalidateQueries({ queryKey: ["admin"] });
      setMsg("সেটিংস সংরক্ষণ হয়েছে।");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "সমস্যা হয়েছে");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-card p-6">
      <h2 className="font-display text-xl uppercase text-foreground">রেফারেল ও ওয়ালেট নিয়ম</h2>
      <p className="mt-1 text-sm text-muted-foreground">এখানে পরিবর্তন করলে পরবর্তী সব ডেলিভারির বোনাস নতুন নিয়ম অনুযায়ী হবে।</p>
      <form onSubmit={submit} className="mt-5 grid gap-4 md:grid-cols-2">
        {RULE_FIELDS.map((f) => (
          <div key={f.key}>
            <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">{f.label}</label>
            <input
              type="number"
              value={f.key in values ? values[f.key] : String(settings[f.key] ?? "")}
              onChange={(e) => setValues((prev) => ({ ...prev, [f.key]: e.target.value }))}
              className="w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
            />
            {f.hint && <p className="mt-1 text-[10px] text-muted-foreground">{f.hint}</p>}
          </div>
        ))}
        <div className="md:col-span-2">
          {err && <p className="text-sm text-destructive">{err}</p>}
          {msg && <p className="text-sm text-accent">{msg}</p>}
          <button
            disabled={busy}
            className="clip-diag mt-2 bg-brand px-6 py-2.5 font-display font-bold text-primary-foreground disabled:opacity-60"
          >
            সংরক্ষণ করুন
          </button>
        </div>
      </form>
    </section>
  );
}

function ProductsTab({ products }: { products: Awaited<ReturnType<typeof getAdminData>>["products"] }) {
  const save = useServerFn(saveProduct);
  const remove = useServerFn(deleteProduct);
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Partial<(typeof products)[0]> | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      const payload: Parameters<typeof save>[0]["data"] = {
        name: editing.name ?? "",
        description: editing.description ?? "",
        category: editing.category ?? "",
        price: Number(editing.price ?? 0),
        compare_at_price: editing.compare_at_price ? Number(editing.compare_at_price) : null,
        image_url: editing.image_url ?? "",
        stock: Number(editing.stock ?? 0),
        is_active: editing.is_active ?? true,
      };
      if (editing.id) payload.id = editing.id;
      await save({ data: payload });
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ["admin"] });
      await qc.invalidateQueries({ queryKey: ["products"] });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-card p-6">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-xl uppercase text-foreground">পণ্য</h2>
        <button
          onClick={() =>
            setEditing({ name: "", description: "", category: "", price: 0, compare_at_price: null, image_url: "", stock: 100, is_active: true })
          }
          className="border border-line px-3 py-1.5 text-xs text-foreground hover:border-brand"
        >
          + নতুন পণ্য
        </button>
      </div>
      {editing && (
        <form onSubmit={submit} className="mb-6 grid gap-3 border-b border-line pb-6 md:grid-cols-2">
          <Input label="নাম" value={editing.name ?? ""} onChange={(v) => setEditing({ ...editing, name: v })} />
          <Input label="ক্যাটাগরি" value={editing.category ?? ""} onChange={(v) => setEditing({ ...editing, category: v })} />
          <Input label="মূল্য" type="number" value={String(editing.price ?? "")} onChange={(v) => setEditing({ ...editing, price: Number(v) })} />
          <Input
            label="আগের মূল্য"
            type="number"
            value={String(editing.compare_at_price ?? "")}
            onChange={(v) => setEditing({ ...editing, compare_at_price: v ? Number(v) : null })}
          />
          <Input label="স্টক" type="number" value={String(editing.stock ?? "")} onChange={(v) => setEditing({ ...editing, stock: Number(v) })} />
          <Input label="ছবির URL" value={editing.image_url ?? ""} onChange={(v) => setEditing({ ...editing, image_url: v })} />
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">বিবরণ</label>
            <textarea
              value={editing.description ?? ""}
              onChange={(e) => setEditing({ ...editing, description: e.target.value })}
              className="w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
              rows={3}
            />
          </div>
          <div className="flex gap-2 md:col-span-2">
            <button disabled={busy} className="clip-diag bg-brand px-4 py-2 font-display text-sm font-bold text-primary-foreground">
              সংরক্ষণ
            </button>
            <button type="button" onClick={() => setEditing(null)} className="border border-line px-4 py-2 text-sm text-foreground">
              বাতিল
            </button>
          </div>
        </form>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left font-display text-[11px] uppercase text-muted-foreground">
              <th className="py-2">নাম</th>
              <th className="py-2">মূল্য</th>
              <th className="py-2">স্টক</th>
              <th className="py-2">স্ট্যাটাস</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody className="text-muted-foreground">
            {products.map((p) => (
              <tr key={p.id} className="border-b border-line/50">
                <td className="py-2 text-foreground">{p.name}</td>
                <td className="py-2">{taka(p.price)}</td>
                <td className="py-2">{p.stock}</td>
                <td className="py-2">{p.is_active ? "সক্রিয়" : "নিষ্ক্রিয়"}</td>
                <td className="py-2">
                  <button onClick={() => setEditing(p)} className="mr-3 text-xs text-brand">
                    এডিট
                  </button>
                  <button
                    onClick={async () => {
                      if (!confirm("নিশ্চিত?")) return;
                      await remove({ data: { id: p.id } });
                      await qc.invalidateQueries({ queryKey: ["admin"] });
                      await qc.invalidateQueries({ queryKey: ["products"] });
                    }}
                    className="text-xs text-destructive"
                  >
                    ডিলিট
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function OrdersTab({ orders }: { orders: Awaited<ReturnType<typeof getAdminData>>["orders"] }) {
  const update = useServerFn(updateOrderStatus);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  async function setStatus(orderId: string, status: string) {
    setBusy(orderId);
    try {
      await update({ data: { orderId, status } });
      await qc.invalidateQueries({ queryKey: ["admin"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel-card p-6">
      <h2 className="mb-4 font-display text-xl uppercase text-foreground">অর্ডার</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left font-display text-[11px] uppercase text-muted-foreground">
              <th className="py-2">তারিখ</th>
              <th className="py-2">গ্রাহক</th>
              <th className="py-2">মোট</th>
              <th className="py-2">স্ট্যাটাস</th>
              <th className="py-2">অ্যাকশন</th>
            </tr>
          </thead>
          <tbody className="text-muted-foreground">
            {orders.map((o) => (
              <tr key={o.id} className="border-b border-line/50">
                <td className="py-2">{new Date(o.created_at).toLocaleDateString("bn-BD")}</td>
                <td className="py-2 text-foreground">{o.customer_name}</td>
                <td className="py-2">{taka(o.total)}</td>
                <td className="py-2">{STATUS_BN[o.status] ?? o.status}</td>
                <td className="py-2">
                  <select
                    disabled={busy === o.id}
                    value={o.status}
                    onChange={(e) => setStatus(o.id, e.target.value)}
                    className="border border-line bg-ink px-2 py-1 text-xs text-foreground outline-none"
                  >
                    <option value="pending">পেন্ডিং</option>
                    <option value="shipped">পাঠানো হয়েছে</option>
                    <option value="delivered">ডেলিভারি হয়েছে</option>
                    <option value="cancelled">বাতিল</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function UsersTab({
  users,
  transactions,
}: {
  users: Awaited<ReturnType<typeof getAdminData>>["users"];
  transactions: Awaited<ReturnType<typeof getAdminData>>["transactions"];
}) {
  return (
    <section className="panel-card p-6">
      <h2 className="mb-4 font-display text-xl uppercase text-foreground">ইউজার</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left font-display text-[11px] uppercase text-muted-foreground">
              <th className="py-2">নাম</th>
              <th className="py-2">মোবাইল</th>
              <th className="py-2">রেফারেল কোড</th>
              <th className="py-2">ওয়ালেট</th>
              <th className="py-2">স্ট্যাটাস</th>
            </tr>
          </thead>
          <tbody className="text-muted-foreground">
            {users.map((u) => (
              <tr key={u.id} className="border-b border-line/50">
                <td className="py-2 text-foreground">{u.full_name || "—"}</td>
                <td className="py-2">{u.phone || "—"}</td>
                <td className="py-2">{u.referral_code}</td>
                <td className="py-2">{taka(u.wallet_balance)}</td>
                <td className="py-2">{u.is_active ? "অ্যাক্টিভ" : "ইনঅ্যাক্টিভ"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="mb-3 mt-8 font-display text-lg uppercase text-foreground">সাম্প্রতিক ওয়ালেট লেনদেন</h3>
      <div className="space-y-1 text-sm">
        {transactions.slice(0, 20).map((t) => (
          <div key={t.id} className="flex justify-between border-b border-line/40 py-1.5">
            <span className="text-muted-foreground">{t.description}</span>
            <span className={Number(t.amount) < 0 ? "text-destructive" : "text-accent"}>{taka(t.amount)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function WithdrawalsTab({ withdrawals }: { withdrawals: Awaited<ReturnType<typeof getAdminData>>["withdrawals"] }) {
  const process = useServerFn(processWithdrawal);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);

  async function act(id: string, approve: boolean) {
    setBusy(id);
    try {
      await process({ data: { id, approve } });
      await qc.invalidateQueries({ queryKey: ["admin"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel-card p-6">
      <h2 className="mb-4 font-display text-xl uppercase text-foreground">উত্তোলন রিকোয়েস্ট</h2>
      <div className="space-y-3">
        {withdrawals.map((w) => (
          <div key={w.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line/50 py-3">
            <div>
              <p className="text-foreground">{taka(w.amount)} · {w.method} · {w.account_number}</p>
              <p className="text-xs text-muted-foreground">{new Date(w.created_at).toLocaleDateString("bn-BD")} · {STATUS_BN[w.status] ?? w.status}</p>
            </div>
            {w.status === "pending" && (
              <div className="flex gap-2">
                <button
                  disabled={busy === w.id}
                  onClick={() => act(w.id, true)}
                  className="clip-diag bg-accent px-3 py-1.5 text-xs font-bold text-accent-foreground disabled:opacity-60"
                >
                  অনুমোদন
                </button>
                <button
                  disabled={busy === w.id}
                  onClick={() => act(w.id, false)}
                  className="border border-line px-3 py-1.5 text-xs text-foreground disabled:opacity-60"
                >
                  বাতিল
                </button>
              </div>
            )}
          </div>
        ))}
        {withdrawals.length === 0 && <p className="text-sm text-muted-foreground">কোনো রিকোয়েস্ট নেই।</p>}
      </div>
    </section>
  );
}

function Input({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <div>
      <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
      />
    </div>
  );
}
