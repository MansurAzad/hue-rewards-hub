import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Header, Footer } from "@/components/Header";
import { getOrderDetail, cancelOrder } from "@/lib/account.functions";
import { taka, dateTimeBn, ORDER_STATUS_BN, statusTone } from "@/lib/format";
import { ErrorRetry, SkeletonRows } from "@/components/QueryState";
import { banglaError } from "@/lib/errors";

export const Route = createFileRoute("/_authenticated/orders/$id")({
  head: () => ({
    meta: [
      { title: "অর্ডারের বিস্তারিত — Cartiva Mart" },
      { name: "description", content: "অর্ডারের পণ্য, খরচের হিসাব ও ডেলিভারি স্ট্যাটাসের ইতিহাস দেখুন।" },
      { property: "og:title", content: "অর্ডারের বিস্তারিত — Cartiva Mart" },
      { property: "og:description", content: "অর্ডার ট্র্যাক করুন।" },
    ],
  }),
  component: OrderDetailPage,
});

const STEPS = ["pending", "confirmed", "shipped", "delivered"];

function OrderDetailPage() {
  const { id } = Route.useParams();
  const fetchOrder = useServerFn(getOrderDetail);
  const cancel = useServerFn(cancelOrder);
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["order", id], queryFn: () => fetchOrder({ data: { id } }), staleTime: 30_000 });

  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");

  const order = data?.order;
  const stepIndex = order ? STEPS.indexOf(order.status) : -1;

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-5">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-2xl uppercase text-foreground">
            অর্ডার <span className="text-brand">/</span>
          </h1>
          <Link to="/dashboard" className="text-sm text-brand">
            ← ড্যাশবোর্ড
          </Link>
        </div>

        {isLoading ? (
          <SkeletonRows rows={3} />
        ) : error || !order ? (
          <ErrorRetry
            onRetry={() => void refetch()}
            message={error ? banglaError(error, "অর্ডার লোড করা যায়নি।") : "অর্ডার পাওয়া যায়নি।"}
          />
        ) : (
          <>
            <section className="panel-card p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-display text-lg text-foreground">অর্ডার #{order.id.slice(0, 8).toUpperCase()}</p>
                  <p className="text-sm text-muted-foreground">{dateTimeBn(order.created_at)}</p>
                </div>
                <span className={`font-display text-lg ${statusTone(order.status)}`}>
                  {ORDER_STATUS_BN[order.status] ?? order.status}
                </span>
              </div>

              {order.status !== "cancelled" && (
                <div className="mt-5 flex items-center gap-1">
                  {STEPS.map((s, i) => (
                    <div key={s} className="flex-1">
                      <div className={`h-1.5 ${i <= stepIndex ? "bg-brand" : "bg-line"}`} />
                      <p className={`mt-1 text-xs ${i <= stepIndex ? "text-brand" : "text-muted-foreground"}`}>
                        {ORDER_STATUS_BN[s]}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              {order.cancel_reason && (
                <p className="mt-3 border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">
                  বাতিলের কারণ: {order.cancel_reason}
                </p>
              )}
            </section>

            <section className="panel-card p-4 sm:p-6">
              <p className="mb-3 font-display uppercase text-muted-foreground">পণ্য</p>
              <div className="space-y-2 text-sm">
                {data.items.map((it) => (
                  <div key={it.id} className="flex items-start justify-between gap-3 border-b border-line/40 pb-2">
                    <span className="text-muted-foreground">
                      {it.product_name} × {it.quantity}
                    </span>
                    <span className="text-foreground">{taka(Number(it.unit_price) * it.quantity)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-1.5 text-sm">
                <Row label="পণ্যমূল্য" value={taka(order.subtotal)} />
                <Row label="ডেলিভারি চার্জ" value={taka(order.delivery_charge)} />
                {Number(order.discount) > 0 && (
                  <Row
                    label={`ছাড়${order.coupon_code ? ` (${order.coupon_code})` : ""}`}
                    value={`- ${taka(order.discount)}`}
                  />
                )}
                <div className="flex justify-between border-t border-line pt-2">
                  <span className="font-display uppercase text-muted-foreground">সর্বমোট</span>
                  <span className="font-display text-2xl text-brand">{taka(order.total)}</span>
                </div>
              </div>
            </section>

            <section className="panel-card p-4 sm:p-6">
              <p className="mb-2 font-display uppercase text-muted-foreground">ডেলিভারি তথ্য</p>
              <p className="text-sm text-foreground">{order.customer_name}</p>
              <p className="text-sm text-muted-foreground">{order.phone}</p>
              <p className="text-sm text-muted-foreground">{order.address}</p>
              <p className="text-xs text-muted-foreground">
                {order.is_inside_dhaka ? "ঢাকার ভেতরে" : "ঢাকার বাইরে"} · ক্যাশ অন ডেলিভারি
              </p>
              {order.note && <p className="mt-2 text-sm text-muted-foreground">নোট: {order.note}</p>}
            </section>

            <section className="panel-card p-4 sm:p-6">
              <p className="mb-3 font-display uppercase text-muted-foreground">স্ট্যাটাস ইতিহাস</p>
              {data.history.length === 0 ? (
                <p className="text-sm text-muted-foreground">কোনো রেকর্ড নেই।</p>
              ) : (
                <div className="space-y-2 text-sm">
                  {data.history.map((h) => (
                    <div key={h.id} className="flex items-start justify-between gap-3 border-b border-line/40 pb-2">
                      <span className={statusTone(h.status)}>
                        {ORDER_STATUS_BN[h.status] ?? h.status}
                        {h.note ? ` — ${h.note}` : ""}
                      </span>
                      <span className="text-xs text-muted-foreground">{dateTimeBn(h.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {order.status === "pending" && (
              <section className="panel-card p-4 sm:p-6">
                <p className="font-display uppercase text-muted-foreground">অর্ডার বাতিল</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="বাতিলের কারণ (ঐচ্ছিক)"
                    className="flex-1 border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
                  />
                  <button
                    onClick={async () => {
                      if (!window.confirm("অর্ডারটি বাতিল করবেন?")) return;
                      setErr("");
                      try {
                        await cancel({ data: { id: order.id, reason } });
                        await qc.invalidateQueries({ queryKey: ["order", id] });
                        await qc.invalidateQueries({ queryKey: ["dashboard"] });
                        await qc.invalidateQueries({ queryKey: ["notifications"] });
                      } catch (e2) {
                        setErr(banglaError(e2));
                      }
                    }}
                    className="border border-destructive/60 px-4 py-2.5 text-sm text-destructive"
                  >
                    অর্ডার বাতিল করুন
                  </button>
                </div>
                {err && <p className="mt-2 text-sm text-destructive">{err}</p>}
              </section>
            )}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground">{value}</span>
    </div>
  );
}
