import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useSuspenseQuery, queryOptions, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Header, Footer } from "@/components/Header";
import { useCart } from "@/lib/cart";
import { useSession } from "@/lib/use-session";
import { placeOrder, listAddresses, validateCoupon, getDashboard } from "@/lib/account.functions";
import { getPublicCommissionSettings, getSiteSettings } from "@/lib/shop.functions";
import { taka, deliveryCharge, getSetting } from "@/lib/format";
import { banglaError } from "@/lib/errors";
import { ErrorRetry } from "@/components/QueryState";

const settingsQuery = queryOptions({
  queryKey: ["commission-settings"],
  queryFn: () => getPublicCommissionSettings(),
  staleTime: 120_000,
});

export const Route = createFileRoute("/checkout")({
  head: () => ({
    meta: [
      { title: "চেকআউট — Cartiva Mart" },
      { name: "description", content: "নাম, মোবাইল ও ঠিকানা দিয়ে ক্যাশ অন ডেলিভারিতে অর্ডার সম্পন্ন করুন।" },
      { property: "og:title", content: "চেকআউট — Cartiva Mart" },
      { property: "og:description", content: "ক্যাশ অন ডেলিভারিতে অর্ডার সম্পন্ন করুন।" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQuery),
  component: Checkout,
});

function Checkout() {
  const { items, total: subtotal, clear } = useCart();
  const { user, loading } = useSession();
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const { data: site } = useQuery({ queryKey: ["site-settings"], queryFn: () => getSiteSettings(), staleTime: 0 });
  const submitOrder = useServerFn(placeOrder);
  const fetchAddresses = useServerFn(listAddresses);
  const fetchDashboard = useServerFn(getDashboard);
  const { data: dashboard } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => fetchDashboard(),
    enabled: !!user,
    staleTime: 0,
  });
  const checkCoupon = useServerFn(validateCoupon);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const {
    data: addresses,
    isError: addressesError,
    refetch: refetchAddresses,
  } = useQuery({
    queryKey: ["addresses"],
    queryFn: () => fetchAddresses(),
    enabled: !!user,
    staleTime: 30_000,
  });

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [insideDhaka, setInsideDhaka] = useState(true);
  const [saveAddr, setSaveAddr] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<{ code: string; discount: number } | null>(null);
  const [couponErr, setCouponErr] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Idempotency key: one per checkout attempt set. A double-click or a
  // retry after a network failure reuses it, so the server returns the
  // original order instead of creating a duplicate. Regenerated whenever
  // the cart/coupon changes, and after a successful order.
  const idempotencyKey = useRef<string>(crypto.randomUUID());
  const cartSignature = items.map((i) => `${i.id}:${i.quantity}`).join(",") + "|" + (coupon?.code ?? "");
  const couponSubtotal = useRef<number | null>(null);
  useEffect(() => {
    if (coupon && couponSubtotal.current !== null && couponSubtotal.current !== subtotal) {
      setCoupon(null);
      setCouponErr("কার্ট বদলেছে — কুপন আবার প্রয়োগ করুন।");
      couponSubtotal.current = null;
    }
  }, [subtotal, coupon]);
  const lastSignature = useRef(cartSignature);
  if (lastSignature.current !== cartSignature) {
    lastSignature.current = cartSignature;
    idempotencyKey.current = crypto.randomUUID();
  }
  const [done, setDone] = useState<{ id: string; total: number } | null>(null);
  const prefilled = useRef(false);
  useEffect(() => {
    if (prefilled.current || !user) return;
    const saved = (addresses ?? [])[0];
    if (saved) {
      prefilled.current = true;
      setName(saved.full_name);
      setPhone(saved.phone);
      setAddress(saved.address);
      setInsideDhaka(saved.is_inside_dhaka);
    } else if (dashboard?.profile) {
      prefilled.current = true;
      if (dashboard.profile.full_name) setName(dashboard.profile.full_name);
      if (dashboard.profile.phone) setPhone(dashboard.profile.phone);
    }
  }, [user, addresses, dashboard]);

  const delivery = deliveryCharge(settings, subtotal, insideDhaka);
  const discount = coupon?.discount ?? 0;
  const grandTotal = Math.max(0, subtotal + delivery - discount);
  const freeMin = getSetting(settings, "free_delivery_min");

  function applyAddress(a: {
    full_name: string;
    phone: string;
    address: string;
    is_inside_dhaka: boolean;
  }) {
    setName(a.full_name);
    setPhone(a.phone);
    setAddress(a.address);
    setInsideDhaka(a.is_inside_dhaka);
  }

  async function applyCoupon() {
    setCouponErr("");
    try {
      const res = await checkCoupon({ data: { code: couponInput, subtotal } });
      setCoupon({ code: res.code, discount: res.discount });
      couponSubtotal.current = subtotal;
    } catch (e) {
      setCoupon(null);
      setCouponErr(banglaError(e, "কুপন প্রয়োগ করা যায়নি"));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await submitOrder({
        data: {
          name,
          phone,
          address,
          note,
          insideDhaka,
          saveAddress: saveAddr,
          coupon: coupon?.code ?? "",
          idempotencyKey: idempotencyKey.current,
          items: items.map((i) => ({ id: i.id, quantity: i.quantity })),
        },
      });
      idempotencyKey.current = crypto.randomUUID();
      clear();
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["dashboard"], refetchType: "all" }),
        qc.invalidateQueries({ queryKey: ["notifications"], refetchType: "all" }),
        qc.invalidateQueries({ queryKey: ["products"], refetchType: "all" }),
        qc.invalidateQueries({ queryKey: ["addresses"], refetchType: "all" }),
      ]);
      setDone({ id: res.orderId, total: res.total });
    } catch (err) {
      setError(banglaError(err, "অর্ডার করা যায়নি। আবার চেষ্টা করুন।"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-5 sm:py-8">
        <h1 className="mb-5 font-display text-2xl uppercase text-foreground sm:text-3xl">
          চেকআউট <span className="text-brand">/</span>
        </h1>

        {done ? (
          <div className="panel-card p-8 text-center">
            <p className="font-display text-2xl text-accent">অর্ডার সফল হয়েছে!</p>
            <p className="mt-3 text-base text-foreground">
              অর্ডার নম্বর: <span className="font-display font-bold tabular-nums">#{done.id.slice(0, 8).toUpperCase()}</span>
            </p>
            <p className="mt-1 text-base text-foreground">
              মোট টাকা: <span className="font-display text-xl font-bold tabular-nums text-brand">{taka(done.total)}</span>
              <span className="text-sm text-muted-foreground"> (ক্যাশ অন ডেলিভারি)</span>
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              আমরা শীঘ্রই আপনাকে কল করব। পণ্য হাতে পেয়ে টাকা পরিশোধ করবেন।
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <button
                onClick={() => navigate({ to: "/orders/$id", params: { id: done.id } })}
                className="clip-diag bg-brand px-5 py-2.5 font-display font-bold text-primary-foreground"
              >
                অর্ডার ট্র্যাক করুন
              </button>
              <Link to="/dashboard" className="border border-line px-5 py-2.5 font-display text-foreground">
                ড্যাশবোর্ড
              </Link>
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="panel-card p-6 sm:p-10 text-center text-muted-foreground">
            কার্ট খালি।{" "}
            <Link to="/" className="text-brand">
              পণ্য দেখুন
            </Link>
          </div>
        ) : !loading && !user ? (
          <div className="panel-card p-6 sm:p-10 text-center">
            <p className="text-muted-foreground">অর্ডার করতে ও রেফারেল বোনাস পেতে লগইন করুন।</p>
            <Link
              to="/auth"
              search={{ redirect: "checkout" }}
              className="clip-diag mt-4 inline-block bg-brand px-6 py-3 font-display font-bold text-primary-foreground"
            >
              লগইন / রেজিস্টার
            </Link>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-5">
            <form onSubmit={submit} className="panel-card order-2 space-y-4 p-4 sm:p-6 md:order-1 md:col-span-3">
              {addressesError && (
                <ErrorRetry onRetry={() => void refetchAddresses()} message="সংরক্ষিত ঠিকানা লোড করা যায়নি। নিচে ঠিকানা লিখে অর্ডার করতে পারবেন।" />
              )}
              {(addresses ?? []).length > 0 && (
                <div>
                  <p className="mb-2 text-xs uppercase text-muted-foreground">সংরক্ষিত ঠিকানা</p>
                  <div className="flex flex-wrap gap-2">
                    {(addresses ?? []).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => applyAddress(a)}
                        className="min-h-11 max-w-full break-words border border-line px-3 py-1.5 text-left text-sm text-muted-foreground hover:border-brand hover:text-foreground"
                      >
                        {a.label} · {a.phone}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="checkout-name" className="mb-1 block text-xs uppercase text-muted-foreground">নাম</label>
                <input
                  id="checkout-name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="min-h-11 w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                />
              </div>
              <div>
                <label htmlFor="checkout-phone" className="mb-1 block text-xs uppercase text-muted-foreground">
                  মোবাইল নম্বর
                </label>
                <input
                  id="checkout-phone"
                  autoComplete="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  required
                  className="min-h-11 w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                />
              </div>
              <div>
                <label htmlFor="checkout-address" className="mb-1 block text-xs uppercase text-muted-foreground">ঠিকানা</label>
                <textarea
                  id="checkout-address"
                  autoComplete="street-address"
                  rows={3}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  required
                  className="w-full resize-none border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                />
              </div>
              <div>
                <label htmlFor="checkout-area" className="mb-1 block text-xs uppercase text-muted-foreground">
                  ডেলিভারি এলাকা
                </label>
                <select
                  id="checkout-area"
                  value={insideDhaka ? "in" : "out"}
                  onChange={(e) => setInsideDhaka(e.target.value === "in")}
                  className="min-h-11 w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                >
                  <option value="in">ঢাকার ভেতরে (৳{getSetting(settings, "delivery_charge_dhaka")})</option>
                  <option value="out">ঢাকার বাইরে (৳{getSetting(settings, "delivery_charge_outside")})</option>
                </select>
                {freeMin > 0 && (
                  <p className="mt-1 text-xs text-accent">৳{freeMin} বা বেশি অর্ডারে ডেলিভারি ফ্রি।</p>
                )}
              </div>
              <div>
                <label htmlFor="checkout-note" className="mb-1 block text-xs uppercase text-muted-foreground">
                  নোট (ঐচ্ছিক)
                </label>
                <input
                  id="checkout-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="ডেলিভারি সংক্রান্ত নির্দেশনা"
                  className="min-h-11 w-full border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                />
              </div>
              <label className="flex min-h-11 items-center gap-2.5 text-sm text-muted-foreground">
                <input type="checkbox" checked={saveAddr} onChange={(e) => setSaveAddr(e.target.checked)} />
                এই ঠিকানা সংরক্ষণ করুন
              </label>

              {error && (
                <p className="border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{error}</p>
              )}
              <button
                type="submit"
                disabled={busy}
                className="btn-primary sticky bottom-3 z-10 w-full py-3.5 text-base shadow-lg sm:static sm:text-lg sm:shadow-none"
              >
                {busy && <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
                {busy ? "পাঠানো হচ্ছে..." : "অর্ডার কনফার্ম করুন →"}
              </button>
              <p className="text-center text-xs text-muted-foreground">ক্যাশ অন ডেলিভারি — এখন কোনো পেমেন্ট নয়</p>
            </form>

            <div className="panel-card order-1 h-fit p-4 sm:p-6 md:order-2 md:col-span-2">
              <p className="font-display uppercase text-muted-foreground">অর্ডার সামারি</p>
              <div className="mt-3 space-y-2 text-sm">
                {items.map((i) => (
                  <div key={i.id} className="flex items-start justify-between gap-3 text-muted-foreground">
                    <span className="min-w-0 break-words">
                      {i.name} × {i.quantity}
                    </span>
                    <span className="shrink-0 tabular-nums text-foreground">{taka(i.price * i.quantity)}</span>
                  </div>
                ))}
              </div>

              {site?.["coupons_enabled"] !== "0" && (
              <div className="mt-4 space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    aria-label="কুপন কোড"
                    placeholder="কুপন কোড"
                    className="min-h-11 min-w-0 flex-1 border border-line bg-ink px-3 py-2 text-sm text-foreground outline-none focus:border-brand"
                  />
                  <button
                    type="button"
                    onClick={applyCoupon}
                    className="min-h-11 w-full shrink-0 border border-line px-4 py-2 text-sm text-foreground hover:border-brand sm:w-auto"
                  >
                    প্রয়োগ
                  </button>
                </div>
                {couponErr && <p className="text-xs text-destructive">{couponErr}</p>}
                {coupon && (
                  <p className="flex items-center gap-2 text-xs text-accent">
                    কুপন {coupon.code} প্রয়োগ হয়েছে — {taka(coupon.discount)} ছাড়
                    <button type="button" className="min-h-11 text-destructive underline"
                      onClick={() => { setCoupon(null); couponSubtotal.current = null; }}>সরান</button>
                  </p>
                )}
              </div>
              )}

              <div className="mt-4 space-y-1.5 border-t border-line pt-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">পণ্যমূল্য</span>
                  <span className="text-foreground">{taka(subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">ডেলিভারি চার্জ</span>
                  <span className="text-foreground">{delivery === 0 ? "ফ্রি" : taka(delivery)}</span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">ছাড়</span>
                    <span className="text-accent">- {taka(discount)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-line pt-2">
                  <span className="font-display uppercase text-muted-foreground">সর্বমোট</span>
                  <span className="font-display text-2xl tabular-nums text-brand">{taka(grandTotal)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
