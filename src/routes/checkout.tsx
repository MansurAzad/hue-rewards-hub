import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Header, Footer } from "@/components/Header";
import { useCart } from "@/lib/cart";
import { useSession } from "@/lib/use-session";
import { placeOrder } from "@/lib/account.functions";
import { taka } from "@/lib/format";

export const Route = createFileRoute("/checkout")({
  head: () => ({
    meta: [
      { title: "চেকআউট — BoltBasket" },
      { name: "description", content: "নাম, মোবাইল ও ঠিকানা দিয়ে ক্যাশ অন ডেলিভারিতে অর্ডার সম্পন্ন করুন।" },
      { property: "og:title", content: "চেকআউট — BoltBasket" },
      { property: "og:description", content: "ক্যাশ অন ডেলিভারিতে অর্ডার সম্পন্ন করুন।" },
    ],
  }),
  component: Checkout,
});

function Checkout() {
  const { items, total, clear } = useCart();
  const { user, loading } = useSession();
  const submitOrder = useServerFn(placeOrder);
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await submitOrder({
        data: { name, phone, address, items: items.map((i) => ({ id: i.id, quantity: i.quantity })) },
      });
      clear();
      setDone(res.orderId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "অর্ডার করা যায়নি");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-4xl px-5 py-8">
        <h1 className="mb-5 -skew-x-3 font-display text-3xl uppercase text-foreground">
          চেকআউট <span className="text-brand">/</span>
        </h1>

        {done ? (
          <div className="panel-card p-8 text-center">
            <p className="font-display text-2xl text-accent">অর্ডার সফল হয়েছে!</p>
            <p className="mt-2 text-sm text-muted-foreground">
              আমরা শীঘ্রই আপনাকে কল করব। পণ্য হাতে পেয়ে টাকা পরিশোধ করবেন।
            </p>
            <Link to="/dashboard" className="mt-5 inline-block text-brand">
              ড্যাশবোর্ডে অর্ডার দেখুন →
            </Link>
          </div>
        ) : items.length === 0 ? (
          <div className="panel-card p-10 text-center text-muted-foreground">
            কার্ট খালি।{" "}
            <Link to="/" className="text-brand">
              পণ্য দেখুন
            </Link>
          </div>
        ) : !loading && !user ? (
          <div className="panel-card p-10 text-center">
            <p className="text-muted-foreground">অর্ডার করতে ও রেফারেল বোনাস পেতে লগইন করুন।</p>
            <Link
              to="/auth"
              search={{ redirect: "checkout" }}
              className="clip-diag mt-4 inline-block -skew-x-6 bg-brand px-6 py-3 font-display font-bold text-primary-foreground"
            >
              লগইন / রেজিস্টার
            </Link>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-5">
            <form onSubmit={submit} className="panel-card space-y-4 p-6 md:col-span-3">
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">নাম</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                  মোবাইল নম্বর
                </label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  required
                  className="w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">ঠিকানা</label>
                <textarea
                  rows={3}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  required
                  className="w-full resize-none border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                />
              </div>
              {error && (
                <p className="border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{error}</p>
              )}
              <button
                type="submit"
                disabled={busy}
                className="clip-diag w-full -skew-x-6 bg-brand py-3.5 font-display text-lg font-bold text-primary-foreground disabled:opacity-60"
              >
                {busy ? "পাঠানো হচ্ছে..." : "অর্ডার কনফার্ম করুন →"}
              </button>
              <p className="text-center text-[11px] text-muted-foreground">ক্যাশ অন ডেলিভারি — এখন কোনো পেমেন্ট নয়</p>
            </form>

            <div className="panel-card h-fit p-6 md:col-span-2">
              <p className="font-display uppercase text-muted-foreground">অর্ডার সামারি</p>
              <div className="mt-3 space-y-2 text-sm">
                {items.map((i) => (
                  <div key={i.id} className="flex justify-between text-muted-foreground">
                    <span>
                      {i.name} × {i.quantity}
                    </span>
                    <span className="text-foreground">{taka(i.price * i.quantity)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
                <span className="font-display uppercase text-muted-foreground">মোট</span>
                <span className="font-display text-2xl text-brand">{taka(total)}</span>
              </div>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
