import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Header, Footer } from "@/components/Header";
import { ErrorRetry, SkeletonRows } from "@/components/QueryState";
import { getWishlist, toggleWishlist } from "@/lib/account.functions";
import { useCart } from "@/lib/cart";
import { taka } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/wishlist")({
  head: () => ({
    meta: [
      { title: "উইশলিস্ট — Cartiva Mart" },
      { name: "description", content: "পছন্দের পণ্যগুলো সংরক্ষণ করে রাখুন এবং পরে অর্ডার করুন।" },
      { property: "og:title", content: "উইশলিস্ট — Cartiva Mart" },
      { property: "og:description", content: "পছন্দের পণ্য সংরক্ষণ করুন।" },
    ],
  }),
  component: WishlistPage,
});

function WishlistPage() {
  const fetchWishlist = useServerFn(getWishlist);
  const toggle = useServerFn(toggleWishlist);
  const qc = useQueryClient();
  const { add } = useCart();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["wishlist"], queryFn: () => fetchWishlist(), staleTime: 30_000 });

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-8 sm:px-5">
        <h1 className="font-display text-2xl uppercase text-foreground sm:text-3xl">
          উইশলিস্ট <span className="text-brand">/</span>
        </h1>

        {isError ? (
          <ErrorRetry onRetry={() => void refetch()} />
        ) : isLoading ? (
          <SkeletonRows rows={2} />
        ) : (data ?? []).length === 0 ? (
          <div className="panel-card p-6 sm:p-10 text-center text-muted-foreground">
            উইশলিস্ট খালি।{" "}
            <Link to="/" className="text-brand">
              পণ্য দেখুন
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
            {(data ?? []).map((row) => {
              const p = row.product as {
                id: string;
                name: string;
                price: number;
                compare_at_price: number | null;
                image_url: string;
                category: string;
                stock: number;
              } | null;
              if (!p) return null;
              return (
                <div key={row.id} className="panel-card flex h-full min-w-0 flex-col overflow-hidden">
                  <Link to="/product/$id" params={{ id: p.id }}>
                    <img
                      src={p.image_url || "/images/placeholder.svg"}
                      alt={p.name}
                      loading="lazy"
                      decoding="async"
                      width={1024}
                      height={1024}
                      className="aspect-square w-full object-cover"
                    />
                  </Link>
                  <div className="flex flex-1 flex-col p-3.5 sm:p-4">
                    <Link to="/product/$id" params={{ id: p.id }} className="font-display text-foreground">
                      {p.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">{p.category}</p>
                    <p className="mt-1 font-display text-xl text-brand">{taka(p.price)}</p>
                    <div className="mt-auto flex flex-col gap-2 pt-3 sm:flex-row">
                      <button
                        disabled={p.stock === 0}
                        onClick={() =>
                          add({ id: p.id, name: p.name, price: Number(p.price), image_url: p.image_url })
                        }
                        className="clip-diag min-h-11 flex-1 bg-brand py-2 font-display text-xs font-bold text-primary-foreground disabled:opacity-50"
                      >
                        {p.stock === 0 ? "স্টক নেই" : "কার্টে"}
                      </button>
                      <button
                        onClick={async () => {
                          await toggle({ data: { productId: p.id } });
                          await qc.invalidateQueries({ queryKey: ["wishlist"] });
                        }}
                        className="min-h-11 border border-line px-3 text-xs text-muted-foreground hover:text-destructive"
                      >
                        মুছুন
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
