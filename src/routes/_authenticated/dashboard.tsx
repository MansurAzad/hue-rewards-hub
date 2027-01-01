import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Header, Footer } from "@/components/Header";
import { ErrorRetry, SkeletonRows } from "@/components/QueryState";
import { banglaError } from "@/lib/errors";
import { getDashboard, requestWithdrawal } from "@/lib/account.functions";
import { getSiteSettings } from "@/lib/shop.functions";
import {
  taka,
  dateBn,
  settingsToLevelRewards,
  getSetting,
  ORDER_STATUS_BN,
  statusTone,
  downloadCsv,
} from "@/lib/format";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "আমার ড্যাশবোর্ড — Cartiva Mart" },
      { name: "description", content: "ওয়ালেট ব্যালেন্স, রেফারেল টিম, অর্ডার ও উত্তোলনের হিসাব দেখুন।" },
      { property: "og:title", content: "আমার ড্যাশবোর্ড — Cartiva Mart" },
      { property: "og:description", content: "ওয়ালেট ও রেফারেল আয় ট্র্যাক করুন।" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const fetchDashboard = useServerFn(getDashboard);
  const withdraw = useServerFn(requestWithdrawal);
  const { data: site } = useQuery({ queryKey: ["site-settings"], queryFn: () => getSiteSettings(), staleTime: 0 });
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => fetchDashboard(),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("bkash");
  const [account, setAccount] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);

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
      setErr(banglaError(e2));
    }
  }

  const referralLink =
    typeof window !== "undefined" && data?.profile
      ? `${window.location.origin}/auth?ref=${data.profile.referral_code}`
      : "";
  const minWithdrawal = data ? getSetting(data.settings, "withdrawal_min") : 100;
  const maxLevels = data ? getSetting(data.settings, "max_levels") : 8;

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto w-full max-w-7xl space-y-4 px-3 py-5 sm:space-y-5 sm:px-5 sm:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-display text-2xl uppercase text-foreground sm:text-3xl">
            আমার ড্যাশবোর্ড <span className="text-brand">/</span>
          </h1>
          <div className="flex flex-wrap items-center gap-2 font-display text-sm">
            <Link to="/wishlist" className="flex min-h-11 items-center rounded-xl border border-line px-3 text-muted-foreground hover:text-foreground">
              উইশলিস্ট {data?.wishlistCount ? `(${data.wishlistCount})` : ""}
            </Link>
            <Link to="/notifications" className="flex min-h-11 items-center rounded-xl border border-line px-3 text-muted-foreground hover:text-foreground">
              নোটিফিকেশন {data?.unreadNotifications ? `(${data.unreadNotifications})` : ""}
            </Link>
            <Link to="/profile" className="flex min-h-11 items-center rounded-xl border border-line px-3 text-muted-foreground hover:text-foreground">
              প্রোফাইল
            </Link>
            {data?.isAdmin && (
              <Link to="/admin" className="flex min-h-11 items-center rounded-xl border border-accent px-3 text-accent">
                অ্যাডমিন প্যানেল →
              </Link>
            )}
          </div>
        </div>

        {isError ? (
          <ErrorRetry onRetry={() => void refetch()} />
        ) : isLoading || !data ? (
          <SkeletonRows />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="ওয়ালেট ব্যালেন্স" value={taka(data.profile?.wallet_balance)} accent />
              <Stat
                label="অ্যাকাউন্ট স্ট্যাটাস"
                value={data.profile?.is_active ? "অ্যাক্টিভ" : "ইনঅ্যাক্টিভ"}
                hint={data.profile?.is_active ? "রেফারেল বোনাস চালু" : "প্রথম পণ্য ডেলিভারির পর অ্যাক্টিভ হবে"}
              />
              <Stat label="মোট অর্ডার" value={String(data.orders.length)} hint={`চলমান: ${data.stats.openOrders}`} />
              <Stat
                label="টিম মেম্বার"
                value={String(data.levels.reduce((s, l) => s + l.members, 0))}
                hint={`${maxLevels} লেভেল পর্যন্ত বোনাস`}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
              <Stat label="মোট খরচ" value={taka(data.stats.spent)} />
              <Stat label="রেফারেল আয়" value={taka(data.stats.referralEarned)} accent />
              <Stat label="ক্যাশব্যাক" value={taka(data.stats.cashback)} accent />
              <Stat label="উত্তোলিত" value={taka(data.stats.withdrawn)} />
              <Stat label="পেন্ডিং উত্তোলন" value={taka(data.stats.pendingWithdrawal)} />
            </div>

            <section className="panel-card p-4 sm:p-6">
              <p className="font-display uppercase text-muted-foreground">আমার Username: <span className="text-lg font-bold text-brand">@{data.profile?.username}</span> · User ID / রেফারেল ID: <span className="text-lg font-bold tracking-widest text-brand">{data.profile?.referral_code}</span></p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <code className="min-w-0 flex-1 break-all border border-line bg-ink px-3 py-2.5 text-sm text-foreground">
                  {referralLink}
                </code>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(referralLink);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    } catch {
                      setCopied(false);
                    }
                  }}
                  className="clip-diag min-h-11 flex-1 bg-accent px-4 py-2.5 font-display text-sm font-bold text-accent-foreground sm:flex-none"
                >
                  {copied ? "✓ কপি হয়েছে" : "কপি"}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Cartiva Mart-এ ক্যাশ অন ডেলিভারিতে কেনাকাটা করুন: ${referralLink}`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-11 flex-1 items-center justify-center border border-line px-4 py-2.5 font-display text-sm text-foreground hover:border-accent sm:flex-none"
                >
                  WhatsApp-এ পাঠান
                </a>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                এই User ID বা লিংক শেয়ার করলে অন্যরা আপনার টিমে যুক্ত হবে।
              </p>
            </section>

            <section className="panel-card p-4 sm:p-6">
              <p className="mb-3 font-display uppercase text-muted-foreground">লেভেল অনুযায়ী টিম ও আয়</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {data.levels.slice(0, maxLevels).map((l) => (
                  <div key={l.level} className="min-w-0 rounded-2xl border border-line bg-ink p-3">
                    <p className="font-display text-xs uppercase text-muted-foreground">লেভেল {l.level}</p>
                    <p className="font-display text-xl tabular-nums text-foreground">{l.members} জন</p>
                    <p className="text-xs text-muted-foreground">অ্যাক্টিভ: {l.active}</p>
                    <p className="text-sm tabular-nums text-accent">{taka(l.earned)} আয়</p>
                    <p className="text-xs text-muted-foreground">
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
                      <span key={d.referral_code} className="max-w-full break-words rounded-full border border-line bg-ink px-3 py-1.5 text-xs">
                        {d.full_name || "নামহীন"} · {d.is_active ? "অ্যাক্টিভ" : "ইনঅ্যাক্টিভ"}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <div className="grid gap-5 lg:grid-cols-5">
              <section className="panel-card p-4 sm:p-6 lg:col-span-3">
                <div className="mb-3 flex items-center justify-between">
                  <p className="font-display uppercase text-muted-foreground">আমার অর্ডার</p>
                  {data.orders.length > 0 && (
                    <button
                      onClick={() =>
                        downloadCsv(
                          "my-orders.csv",
                          data.orders.map((o) => ({
                            তারিখ: dateBn(o.created_at),
                            পণ্যমূল্য: o.subtotal,
                            ডেলিভারি: o.delivery_charge,
                            ছাড়: o.discount,
                            মোট: o.total,
                            স্ট্যাটাস: ORDER_STATUS_BN[o.status] ?? o.status,
                          })),
                        )
                      }
                      className="min-h-11 shrink-0 border border-line px-3 py-1 text-sm uppercase text-muted-foreground"
                    >
                      CSV
                    </button>
                  )}
                </div>
                {data.orders.length === 0 ? (
                  <p className="text-sm text-muted-foreground">এখনো কোনো অর্ডার নেই।</p>
                ) : (
                  <>
                  <div className="space-y-2.5 md:hidden">
                    {data.orders.map((o) => (
                      <div key={o.id} className="min-w-0 rounded-2xl border border-line bg-ink p-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm text-muted-foreground">{dateBn(o.created_at)}</p>
                            <p className={`mt-0.5 text-sm ${statusTone(o.status)}`}>
                              {ORDER_STATUS_BN[o.status] ?? o.status}
                            </p>
                          </div>
                          <p className="shrink-0 font-display text-lg tabular-nums text-foreground">{taka(o.total)}</p>
                        </div>
                        <Link
                          to="/orders/$id"
                          params={{ id: o.id }}
                          className="mt-2.5 flex min-h-11 items-center justify-center rounded-xl border border-line text-sm text-brand"
                        >
                          বিস্তারিত →
                        </Link>
                      </div>
                    ))}
                  </div>
                  <div className="table-scroll hidden md:block">
                    <table className="w-full min-w-[30rem] text-sm">
                      <thead>
                        <tr className="border-b border-line text-left font-display text-xs uppercase text-muted-foreground">
                          <th className="whitespace-nowrap py-2 pr-3">তারিখ</th>
                          <th className="whitespace-nowrap py-2 pr-3">মোট</th>
                          <th className="whitespace-nowrap py-2 pr-3">স্ট্যাটাস</th>
                          <th className="py-2"></th>
                        </tr>
                      </thead>
                      <tbody className="text-muted-foreground">
                        {data.orders.map((o) => (
                          <tr key={o.id} className="border-b border-line/50">
                            <td className="whitespace-nowrap py-2 pr-3">{dateBn(o.created_at)}</td>
                            <td className="whitespace-nowrap py-2 pr-3 font-display tabular-nums text-foreground">{taka(o.total)}</td>
                            <td className={`whitespace-nowrap py-2 pr-3 ${statusTone(o.status)}`}>
                              {ORDER_STATUS_BN[o.status] ?? o.status}
                            </td>
                            <td className="py-2 text-right">
                              <Link to="/orders/$id" params={{ id: o.id }} className="flex min-h-11 items-center justify-end whitespace-nowrap text-sm text-brand">
                                বিস্তারিত →
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  </>
                )}

                <div className="mb-3 mt-6 flex items-center justify-between">
                  <p className="font-display uppercase text-muted-foreground">ওয়ালেট হিস্ট্রি</p>
                  {data.transactions.length > 0 && (
                    <button
                      onClick={() =>
                        downloadCsv(
                          "wallet-history.csv",
                          data.transactions.map((t) => ({
                            তারিখ: dateBn(t.created_at),
                            বিবরণ: t.description,
                            লেভেল: t.level ?? "",
                            পরিমাণ: t.amount,
                          })),
                        )
                      }
                      className="min-h-11 shrink-0 border border-line px-3 py-1 text-sm uppercase text-muted-foreground"
                    >
                      CSV
                    </button>
                  )}
                </div>
                {data.transactions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">এখনো কোনো লেনদেন নেই।</p>
                ) : (
                  <div className="space-y-2 text-sm">
                    {data.transactions.map((t) => (
                      <div key={t.id} className="flex min-w-0 items-start justify-between gap-3 rounded-2xl border border-line/60 bg-ink p-3">
                        <span className="min-w-0 break-words text-muted-foreground">
                          {t.description}
                          <span className="ml-2 text-xs text-muted-foreground/70">{dateBn(t.created_at)}</span>
                        </span>
                        <span className={`shrink-0 tabular-nums ${Number(t.amount) < 0 ? "text-destructive" : "text-accent"}`}>
                          {taka(t.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel-card h-fit p-4 sm:p-6 lg:col-span-2">
                <p className="font-display uppercase text-muted-foreground">টাকা উত্তোলন</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  সর্বনিম্ন {taka(minWithdrawal)} · উত্তোলনযোগ্য{" "}
                  {taka(Number(data.profile?.wallet_balance ?? 0) - data.stats.pendingWithdrawal)}
                </p>
                {site?.["withdrawals_enabled"] === "0" ? (
                  <p className="mt-3 text-sm text-muted-foreground">উত্তোলনের অনুরোধ আপাতত বন্ধ আছে।</p>
                ) : (
                <form onSubmit={submitWithdraw} className="mt-3 space-y-3">
                  <label htmlFor="withdraw-amount" className="block text-xs uppercase text-muted-foreground">
                    পরিমাণ
                  </label>
                  <input
                    id="withdraw-amount"
                    inputMode="numeric"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={`পরিমাণ (সর্বনিম্ন ${minWithdrawal})`}
                    className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                  />
                  <label htmlFor="withdraw-method" className="block text-xs uppercase text-muted-foreground">
                    মাধ্যম
                  </label>
                  <select
                    id="withdraw-method"
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                  >
                    <option value="bkash">বিকাশ</option>
                    <option value="nagad">নগদ</option>
                    <option value="rocket">রকেট</option>
                  </select>
                  <label htmlFor="withdraw-account" className="block text-xs uppercase text-muted-foreground">
                    অ্যাকাউন্ট নম্বর
                  </label>
                  <input
                    id="withdraw-account"
                    inputMode="tel"
                    autoComplete="off"
                    value={account}
                    onChange={(e) => setAccount(e.target.value)}
                    placeholder="অ্যাকাউন্ট নম্বর"
                    className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                  />
                  {err && <p className="text-sm text-destructive">{err}</p>}
                  {msg && <p className="text-sm text-accent">{msg}</p>}
                  <button className="clip-diag min-h-11 w-full bg-brand py-3 font-display font-bold text-primary-foreground">
                    রিকোয়েস্ট পাঠান
                  </button>
                </form>
                )}

                {data.withdrawals.length > 0 && (
                  <div className="mt-4 space-y-2 text-sm">
                    {data.withdrawals.map((w) => (
                      <div key={w.id} className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-2xl border border-line/60 bg-ink p-3">
                        <span className="text-muted-foreground">
                          {taka(w.amount)} · {w.method}
                        </span>
                        <span className={statusTone(w.status)}>
                          {ORDER_STATUS_BN[w.status] ?? w.status}
                        </span>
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
    <div className="panel-card h-full min-w-0 p-3.5 sm:p-4">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className={`mt-1 break-words font-display text-xl tabular-nums leading-snug sm:text-2xl ${accent ? "text-accent" : "text-foreground"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
