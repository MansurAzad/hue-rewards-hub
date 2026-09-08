import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Header, Footer } from "@/components/Header";
import { getDashboard, requestWithdrawal } from "@/lib/account.functions";
import { taka, settingsToLevelRewards, getSetting } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "আমার ড্যাশবোর্ড — BoltBasket" },
      { name: "description", content: "ওয়ালেট ব্যালেন্স, রেফারেল টিম, অর্ডার ও উত্তোলনের হিসাব দেখুন।" },
      { property: "og:title", content: "আমার ড্যাশবোর্ড — BoltBasket" },
      { property: "og:description", content: "ওয়ালেট ও রেফারেল আয় ট্র্যাক করুন।" },
    ],
  }),
  component: Dashboard,
});

const STATUS_BN: Record<string, string> = {
  pending: "পেন্ডিং",
  shipped: "পাঠানো হয়েছে",
  delivered: "ডেলিভারি হয়েছে",
  cancelled: "বাতিল",
  approved: "অনুমোদিত",
  rejected: "বাতিল",
};

function Dashboard() {
  const fetchDashboard = useServerFn(getDashboard);
  const withdraw = useServerFn(requestWithdrawal);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["dashboard"], queryFn: () => fetchDashboard() });

  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("bkash");
  const [account, setAccount] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function submitWithdraw(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      await withdraw({ data: { amount: Number(amount), method, account_number: account } });
      setMsg("উত্তোলনের রিকোয়েস্ট জমা হয়েছে। অ্যাডমিন অনুমোদনের পর টাকা পাঠানো হবে।");
      setAmount("");
      setAccount("");
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "সমস্যা হয়েছে");
    }
  }

  const referralLink =
    typeof window !== "undefined" && data?.profile
      ? `${window.location.origin}/auth?ref=${data.profile.referral_code}`
      : "";

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-7xl space-y-6 px-5 py-8">
        <div className="flex items-center justify-between">
          <h1 className="-skew-x-3 font-display text-3xl uppercase text-foreground">
            আমার ড্যাশবোর্ড <span className="text-brand">/</span>
          </h1>
          {data?.isAdmin && (
            <Link to="/admin" className="font-display text-xs uppercase tracking-wide text-accent">
              অ্যাডমিন প্যানেল →
            </Link>
          )}
        </div>

        {isLoading || !data ? (
          <p className="text-muted-foreground">লোড হচ্ছে...</p>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-4">
              <Stat label="ওয়ালেট ব্যালেন্স" value={taka(data.profile?.wallet_balance)} accent />
              <Stat
                label="অ্যাকাউন্ট স্ট্যাটাস"
                value={data.profile?.is_active ? "অ্যাক্টিভ" : "ইনঅ্যাক্টিভ"}
                hint={data.profile?.is_active ? "রেফারেল বোনাস চালু" : "প্রথম পণ্য ডেলিভারির পর অ্যাক্টিভ হবে"}
              />
              <Stat label="মোট অর্ডার" value={String(data.orders.length)} />
              <Stat
                label="টিম মেম্বার"
                value={String(data.levels.reduce((s, l) => s + l.members, 0))}
                hint={`${getSetting(data.settings, "max_levels")} লেভেল পর্যন্ত বোনাস`}
              />
            </div>

            <section className="panel-card p-6">
              <p className="font-display uppercase tracking-wide text-muted-foreground">আমার রেফারেল লিংক</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="flex-1 overflow-x-auto border border-line bg-ink px-3 py-2.5 text-sm text-foreground">
                  {referralLink}
                </code>
                <button
                  onClick={() => navigator.clipboard.writeText(referralLink)}
                  className="clip-diag bg-accent px-4 py-2.5 font-display text-sm font-bold text-accent-foreground"
                >
                  কপি
                </button>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                রেফারেল কোড: <span className="text-brand">{data.profile?.referral_code}</span>
              </p>
            </section>

            <section className="panel-card p-6">
              <p className="mb-3 font-display uppercase tracking-wide text-muted-foreground">লেভেল অনুযায়ী টিম ও আয়</p>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                {data.levels.slice(0, getSetting(data.settings, "max_levels")).map((l) => (
                  <div key={l.level} className="border border-line bg-ink p-3">
                    <p className="font-display text-xs uppercase text-muted-foreground">লেভেল {l.level}</p>
                    <p className="font-display text-xl text-foreground">{l.members} জন</p>
                    <p className="text-xs text-accent">{taka(l.earned)} আয়</p>
                    <p className="text-[10px] text-muted-foreground">
                      {settingsToLevelRewards(data.settings).find((r) => r.level === l.level)?.label}
                    </p>
                  </div>
                ))}
              </div>
              {data.directs.length > 0 && (
                <div className="mt-4">
                  <p className="mb-2 font-display text-xs uppercase text-muted-foreground">সরাসরি রেফার (লেভেল ১)</p>
                  <div className="flex flex-wrap gap-2">
                    {data.directs.map((d) => (
                      <span key={d.referral_code} className="border border-line bg-ink px-3 py-1.5 text-xs">
                        {d.full_name || "নামহীন"} · {d.is_active ? "অ্যাক্টিভ" : "ইনঅ্যাক্টিভ"}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <div className="grid gap-5 lg:grid-cols-5">
              <section className="panel-card p-6 lg:col-span-3">
                <p className="mb-3 font-display uppercase tracking-wide text-muted-foreground">আমার অর্ডার</p>
                {data.orders.length === 0 ? (
                  <p className="text-sm text-muted-foreground">এখনো কোনো অর্ডার নেই।</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line text-left font-display text-[11px] uppercase text-muted-foreground">
                        <th className="py-2">তারিখ</th>
                        <th className="py-2">মোট</th>
                        <th className="py-2">স্ট্যাটাস</th>
                      </tr>
                    </thead>
                    <tbody className="text-muted-foreground">
                      {data.orders.map((o) => (
                        <tr key={o.id} className="border-b border-line/50">
                          <td className="py-2">{new Date(o.created_at).toLocaleDateString("bn-BD")}</td>
                          <td className="py-2 font-display text-foreground">{taka(o.total)}</td>
                          <td className="py-2">{STATUS_BN[o.status] ?? o.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                <p className="mb-3 mt-6 font-display uppercase tracking-wide text-muted-foreground">ওয়ালেট হিস্ট্রি</p>
                {data.transactions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">এখনো কোনো লেনদেন নেই।</p>
                ) : (
                  <div className="space-y-1 text-sm">
                    {data.transactions.map((t) => (
                      <div key={t.id} className="flex justify-between border-b border-line/40 py-1.5">
                        <span className="text-muted-foreground">{t.description}</span>
                        <span className={Number(t.amount) < 0 ? "text-destructive" : "text-accent"}>
                          {taka(t.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel-card h-fit p-6 lg:col-span-2">
                <p className="font-display uppercase tracking-wide text-muted-foreground">টাকা উত্তোলন</p>
                <form onSubmit={submitWithdraw} className="mt-3 space-y-3">
                  <input
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="পরিমাণ (সর্বনিম্ন ১০০)"
                    className="w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                  />
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    className="w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                  >
                    <option value="bkash">বিকাশ</option>
                    <option value="nagad">নগদ</option>
                    <option value="rocket">রকেট</option>
                  </select>
                  <input
                    value={account}
                    onChange={(e) => setAccount(e.target.value)}
                    placeholder="অ্যাকাউন্ট নম্বর"
                    className="w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                  />
                  {err && <p className="text-sm text-destructive">{err}</p>}
                  {msg && <p className="text-sm text-accent">{msg}</p>}
                  <button className="clip-diag w-full bg-brand py-3 font-display font-bold text-primary-foreground">
                    রিকোয়েস্ট পাঠান
                  </button>
                </form>

                {data.withdrawals.length > 0 && (
                  <div className="mt-4 space-y-1 text-sm">
                    {data.withdrawals.map((w) => (
                      <div key={w.id} className="flex justify-between border-b border-line/40 py-1.5">
                        <span className="text-muted-foreground">{taka(w.amount)}</span>
                        <span className="text-foreground">{STATUS_BN[w.status] ?? w.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}

function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: boolean }) {
  return (
    <div className="panel-card p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 font-display text-3xl ${accent ? "text-accent" : "text-foreground"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
