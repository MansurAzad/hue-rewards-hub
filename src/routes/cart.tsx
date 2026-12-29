import { createFileRoute, Link } from "@tanstack/react-router";
import { Header, Footer } from "@/components/Header";
import { useCart } from "@/lib/cart";
import { taka } from "@/lib/format";

export const Route = createFileRoute("/cart")({
  head: () => ({
    meta: [
      { title: "কার্ট — Cartiva Mart" },
      { name: "description", content: "আপনার কার্টে থাকা পণ্যগুলো দেখুন ও ক্যাশ অন ডেলিভারিতে অর্ডার করুন।" },
      { property: "og:title", content: "কার্ট — Cartiva Mart" },
      { property: "og:description", content: "কার্টের পণ্য দেখে চেকআউট করুন।" },
    ],
  }),
  component: CartPage,
});

function CartPage() {
  const { items, setQty, remove, total } = useCart();

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-5">
        <h1 className="mb-5 -skew-x-3 font-display text-3xl uppercase text-foreground">
          আপনার কার্ট <span className="text-brand">/</span>
        </h1>
        {items.length === 0 ? (
          <div className="panel-card p-6 sm:p-10 text-center text-muted-foreground">
            কার্ট খালি।{" "}
            <Link to="/" className="text-brand">
              পণ্য দেখুন
            </Link>
          </div>
        ) : (
          <div className="panel-card divide-y divide-line">
            {items.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-3 p-4 sm:gap-4">
                <img src={i.image_url || "/images/p1.jpg"} alt={i.name} loading="lazy" decoding="async" width={128} height={128} className="size-16 object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="break-words font-display text-foreground">{i.name}</p>
                  <p className="text-sm text-brand">{taka(i.price)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setQty(i.id, i.quantity - 1)} aria-label="পরিমাণ কমান" className="min-h-11 min-w-11 border border-line px-3 py-1">
                    −
                  </button>
                  <span className="w-8 text-center font-display text-foreground">{i.quantity}</span>
                  <button onClick={() => setQty(i.id, i.quantity + 1)} aria-label="পরিমাণ বাড়ান" className="min-h-11 min-w-11 border border-line px-3 py-1">
                    +
                  </button>
                </div>
                <button onClick={() => remove(i.id)} className="min-h-11 text-xs uppercase text-muted-foreground">
                  মুছুন
                </button>
              </div>
            ))}
            <div className="flex items-center justify-between p-4">
              <span className="font-display uppercase text-muted-foreground">মোট</span>
              <span className="font-display text-2xl text-foreground">{taka(total)}</span>
            </div>
            <div className="p-4">
              <Link
                to="/checkout"
                className="clip-diag block -skew-x-6 bg-brand py-3.5 text-center font-display text-lg font-bold text-primary-foreground"
              >
                চেকআউট করুন →
              </Link>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
