import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { listProducts, getPublicCommissionSettings } from "@/lib/shop.functions";
import { Header, Footer } from "@/components/Header";
import { useCart } from "@/lib/cart";
import { taka, getSetting } from "@/lib/format";

const productsQuery = queryOptions({
  queryKey: ["products"],
  queryFn: () => listProducts(),
  staleTime: 120_000,
});

const settingsQuery = queryOptions({
  queryKey: ["commission-settings"],
  queryFn: () => getPublicCommissionSettings(),
  staleTime: 120_000,
});

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Cartiva Mart — ক্যাশ অন ডেলিভারিতে কেনাকাটা ও রেফারেল আয়" },
      {
        name: "description",
        content:
          "নাম, মোবাইল আর ঠিকানা দিয়েই অর্ডার করুন, পণ্য হাতে পেয়ে টাকা দিন। ৮ লেভেল পর্যন্ত রেফারেল বোনাস ওয়ালেটে জমা হয়।",
      },
      { property: "og:title", content: "Cartiva Mart — ক্যাশ অন ডেলিভারি অনলাইন শপ" },
      {
        property: "og:description",
        content: "অর্ডার করুন, ডেলিভারিতে টাকা দিন এবং রেফারেল থেকে আয় করুন।",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://www.cartivamartbd.com/" },
      { property: "og:image", content: "https://www.cartivamartbd.com/images/p1.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://www.cartivamartbd.com/images/p1.jpg" },
    ],
    links: [{ rel: "canonical", href: "https://www.cartivamartbd.com/" }],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(productsQuery),
      context.queryClient.ensureQueryData(settingsQuery),
    ]),
  component: Index,
});

type Sort = "new" | "price-asc" | "price-desc" | "rating";

function Index() {
  const { data: products } = useSuspenseQuery(productsQuery);
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const { add } = useCart();

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<Sort>("new");
  const [maxPrice, setMaxPrice] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);

  const categories = useMemo(
    () => [...new Set(products.map((p) => p.category).filter(Boolean))].sort(),
    [products],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const cap = Number(maxPrice);
    let list = products.filter((p) => {
      if (q && !`${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q)) return false;
      if (category !== "all" && p.category !== category) return false;
      if (Number.isFinite(cap) && cap > 0 && Number(p.price) > cap) return false;
      if (inStockOnly && p.stock === 0) return false;
      return true;
    });
    list = [...list];
    if (sort === "price-asc") list.sort((a, b) => Number(a.price) - Number(b.price));
    if (sort === "price-desc") list.sort((a, b) => Number(b.price) - Number(a.price));
    if (sort === "rating") list.sort((a, b) => b.rating - a.rating);
    if (sort === "new")
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return list;
  }, [products, search, category, maxPrice, inStockOnly, sort]);

  const featured = products.filter((p) => p.is_featured).slice(0, 4);
  const freeMin = getSetting(settings, "free_delivery_min");

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:px-5">
        <section className="panel-card relative overflow-hidden p-5 sm:p-8 md:p-12">
          <div className="absolute -right-16 bottom-0 top-0 w-2/3 -skew-x-12 bg-brand/10" />
          <div className="clip-diag absolute right-24 top-6 h-16 w-16 -skew-x-12 bg-accent" />
          <div className="relative max-w-xl">
            <p className="mb-3 font-display text-xs uppercase tracking-[0.3em] text-brand">সারা বাংলাদেশে ডেলিভারি</p>
            <h1 className="-skew-x-3 font-display text-4xl font-bold uppercase leading-[0.95] text-foreground sm:text-5xl md:text-6xl">
              পণ্য হাতে
              <br />
              <span className="text-brand">পেয়ে টাকা</span>
            </h1>
            <p className="mt-4 max-w-sm text-muted-foreground">
              কার্ড লাগবে না — শুধু নাম, মোবাইল আর ঠিকানা। {getSetting(settings, "max_levels")} লেভেল পর্যন্ত রেফারেল
              বোনাস ওয়ালেটে জমা হয় — লেভেল ১-এ ৳{getSetting(settings, "level1_fixed")}, লেভেল ২-এ ৳
              {getSetting(settings, "level2_fixed")}, লেভেল ৩-এ ৳{getSetting(settings, "level3_fixed")}।
              {freeMin > 0 ? ` ৳${freeMin}+ অর্ডারে ফ্রি ডেলিভারি।` : ""}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href="#products"
                className="clip-diag flex min-h-11 -skew-x-6 items-center bg-accent px-6 py-3 font-display font-bold tracking-wide text-accent-foreground"
              >
                এখনই কিনুন
              </a>
              <Link
                to="/dashboard"
                className="flex min-h-11 -skew-x-6 items-center border border-line px-6 py-3 font-display tracking-wide text-muted-foreground"
              >
                রেফারেল আয়
              </Link>
            </div>
          </div>
        </section>

        {featured.length > 0 && (
          <section>
            <h2 className="mb-4 -skew-x-3 font-display text-2xl uppercase text-foreground">
              ফিচার্ড <span className="text-brand">/</span>
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
              {featured.map((p) => (
                <ProductCard key={p.id} p={p} onAdd={add} />
              ))}
            </div>
          </section>
        )}

        <section id="products" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="-skew-x-3 font-display text-3xl uppercase text-foreground">
              সব পণ্য <span className="text-brand">/</span>
            </h2>
            <span className="font-display text-sm uppercase tracking-wide text-muted-foreground">
              {filtered.length} / {products.length} টি পণ্য
            </span>
          </div>

          <div className="panel-card grid gap-3 p-4 md:grid-cols-4">
            <input
              aria-label="পণ্য খুঁজুন"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="পণ্য খুঁজুন..."
              className="border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand md:col-span-2"
            />
            <select
              aria-label="সাজান"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
            >
              <option value="new">নতুন আগে</option>
              <option value="price-asc">দাম: কম থেকে বেশি</option>
              <option value="price-desc">দাম: বেশি থেকে কম</option>
              <option value="rating">রেটিং</option>
            </select>
            <input
              aria-label="সর্বোচ্চ দাম"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              type="number"
              inputMode="numeric"
              placeholder="সর্বোচ্চ দাম"
              className="border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
            />
            <div className="flex flex-wrap items-center gap-2 md:col-span-4">
              <span className="text-xs text-muted-foreground">গ্রুপ:</span>
              <button
                onClick={() => setCategory("all")}
                className={`min-h-11 border px-3 py-1.5 text-xs font-display uppercase sm:min-h-0 ${
                  category === "all" ? "border-brand bg-brand text-primary-foreground" : "border-line text-muted-foreground"
                }`}
              >
                সব
              </button>
              {categories.map((c) => (
                <button
                  key={c}
                  onClick={() => setCategory(c)}
                  className={`min-h-11 border px-3 py-1.5 text-xs font-display uppercase sm:min-h-0 ${
                    category === c ? "border-brand bg-brand text-primary-foreground" : "border-line text-muted-foreground"
                  }`}
                >
                  {c}
                </button>
              ))}
              <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} />
                শুধু স্টকে আছে
              </label>
            </div>
          </div>

          {products.length === 0 ? (
            <div className="panel-card p-6 sm:p-10 text-center">
              <p className="font-display text-2xl uppercase text-foreground">শীঘ্রই পণ্য আসছে</p>
              <p className="mt-2 text-sm text-muted-foreground">আমরা পণ্য সাজাচ্ছি। কিছুদিন পর আবার দেখুন।</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="panel-card p-6 sm:p-10 text-center text-muted-foreground">
              <p>এই ফিল্টারে কোনো পণ্য পাওয়া যায়নি।</p>
              <button
                onClick={() => {
                  setSearch("");
                  setCategory("all");
                  setMaxPrice("");
                  setInStockOnly(false);
                  setSort("new");
                }}
                className="clip-diag mt-4 min-h-11 bg-brand px-5 py-2.5 font-display text-sm font-bold text-primary-foreground"
              >
                ফিল্টার মুছুন
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
              {filtered.map((p) => (
                <ProductCard key={p.id} p={p} onAdd={add} />
              ))}
            </div>
          )}
        </section>

      </main>
      <Footer />
    </div>
  );
}

export function Stars({ rating }: { rating: number }) {
  const full = Math.round(rating);
  return (
    <span className="text-xs text-accent" aria-label={`রেটিং ${rating}`}>
      {"★".repeat(full)}
      <span className="text-muted-foreground">{"★".repeat(5 - full)}</span>
    </span>
  );
}

function ProductCard({
  p,
  onAdd,
}: {
  p: Awaited<ReturnType<typeof listProducts>>[number];
  onAdd: (item: { id: string; name: string; price: number; image_url: string }) => void;
}) {
  return (
    <div className="panel-card group transition hover:border-brand/60">
      <Link to="/product/$id" params={{ id: p.id }} className="relative block">
        <img
          src={p.image_url || "/images/placeholder.svg"}
          alt={p.name}
          loading="lazy"
          decoding="async"
          width={1024}
          height={1024}
          className="aspect-square w-full object-cover"
        />
        {p.stock === 0 && (
          <span className="absolute left-2 top-2 bg-destructive px-2 py-1 text-[10px] font-bold text-foreground">
            স্টক নেই
          </span>
        )}
        {p.stock > 0 && p.stock <= 5 && (
          <span className="absolute left-2 top-2 bg-accent px-2 py-1 text-[10px] font-bold text-accent-foreground">
            মাত্র {p.stock} টি
          </span>
        )}
      </Link>
      <div className="p-3 sm:p-4">
        <Link to="/product/$id" params={{ id: p.id }} className="block break-words font-display text-base leading-tight text-foreground sm:text-lg">
          {p.name}
        </Link>
        <p className="mb-1 text-xs text-muted-foreground">{p.category}</p>
        {p.review_count > 0 && (
          <p className="mb-1">
            <Stars rating={p.rating} />{" "}
            <span className="text-[10px] text-muted-foreground">({p.review_count})</span>
          </p>
        )}
        <div className="flex items-center gap-2">
          <span className="font-display text-xl text-brand">{taka(p.price)}</span>
          {p.compare_at_price ? (
            <span className="text-xs text-muted-foreground line-through">{taka(p.compare_at_price)}</span>
          ) : null}
        </div>
        <button
          disabled={p.stock === 0}
          onClick={() => onAdd({ id: p.id, name: p.name, price: Number(p.price), image_url: p.image_url })}
          className="clip-diag mt-3 min-h-11 w-full bg-brand py-2 font-display text-sm font-bold text-primary-foreground disabled:opacity-50"
        >
          {p.stock === 0 ? "স্টক নেই" : "কার্টে যোগ করুন"}
        </button>
      </div>
    </div>
  );
}
