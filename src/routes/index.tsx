import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { listProducts, getPublicCommissionSettings } from "@/lib/shop.functions";
import { Header, Footer } from "@/components/Header";
import { useCart } from "@/lib/cart";
import { taka, settingsToLevelRewards, getSetting } from "@/lib/format";

const productsQuery = queryOptions({
  queryKey: ["products"],
  queryFn: () => listProducts(),
});

const settingsQuery = queryOptions({
  queryKey: ["commission-settings"],
  queryFn: () => getPublicCommissionSettings(),
});

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Cartiva Mart — ক্যাশ অন ডেলিভারিতে কেনাকাটা ও রেফারেল আয়" },
      {
        name: "description",
        content:
          "নাম, মোবাইল আর ঠিকানা দিয়েই অর্ডার করুন, পণ্য হাতে পেয়ে টাকা দিন। ১০ লেভেল পর্যন্ত রেফারেল বোনাস ওয়ালেটে জমা হয়।",
      },
      { property: "og:title", content: "Cartiva Mart — ক্যাশ অন ডেলিভারি অনলাইন শপ" },
      {
        property: "og:description",
        content: "অর্ডার করুন, ডেলিভারিতে টাকা দিন এবং রেফারেল থেকে আয় করুন।",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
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
  const levelRewards = settingsToLevelRewards(settings);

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
    return list;
  }, [products, search, category, maxPrice, inStockOnly, sort]);

  const featured = products.filter((p) => p.is_featured).slice(0, 4);
  const freeMin = getSetting(settings, "free_delivery_min");

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-7xl space-y-10 px-5 py-8">
        <section className="panel-card relative overflow-hidden p-8 md:p-12">
          <div className="absolute -right-16 bottom-0 top-0 w-2/3 -skew-x-12 bg-brand/10" />
          <div className="clip-diag absolute right-24 top-6 h-16 w-16 -skew-x-12 bg-accent" />
          <div className="relative max-w-xl">
            <p className="mb-3 font-display text-xs uppercase tracking-[0.3em] text-brand">সারা বাংলাদেশে ডেলিভারি</p>
            <h1 className="-skew-x-3 font-display text-5xl font-bold uppercase leading-[0.95] text-foreground md:text-6xl">
              পণ্য হাতে
              <br />
              <span className="text-brand">পেয়ে টাকা</span>
            </h1>
            <p className="mt-4 max-w-sm text-muted-foreground">
              কার্ড লাগবে না — শুধু নাম, মোবাইল আর ঠিকানা। প্রতিটি ডেলিভারিতে ওয়ালেটে ৳
              {getSetting(settings, "self_cashback")} ক্যাশব্যাক আর {getSetting(settings, "max_levels")} লেভেল রেফারেল
              বোনাস।
              {freeMin > 0 ? ` ৳${freeMin}+ অর্ডারে ফ্রি ডেলিভারি।` : ""}
            </p>
            <div className="mt-6 flex gap-3">
              <a
                href="#products"
                className="clip-diag -skew-x-6 bg-accent px-6 py-3 font-display font-bold tracking-wide text-accent-foreground"
              >
                এখনই কিনুন
              </a>
              <Link
                to="/dashboard"
                className="-skew-x-6 border border-line px-6 py-3 font-display tracking-wide text-muted-foreground"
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
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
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
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="পণ্য খুঁজুন..."
              className="border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand md:col-span-2"
            />
            <select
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
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              type="number"
              placeholder="সর্বোচ্চ দাম"
              className="border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
            />
            <div className="flex flex-wrap items-center gap-2 md:col-span-4">
              <button
                onClick={() => setCategory("all")}
                className={`border px-3 py-1.5 text-xs font-display uppercase ${
                  category === "all" ? "border-brand bg-brand text-primary-foreground" : "border-line text-muted-foreground"
                }`}
              >
                সব
              </button>
              {categories.map((c) => (
                <button
                  key={c}
                  onClick={() => setCategory(c)}
                  className={`border px-3 py-1.5 text-xs font-display uppercase ${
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

          {filtered.length === 0 ? (
            <div className="panel-card p-10 text-center text-muted-foreground">এই ফিল্টারে কোনো পণ্য পাওয়া যায়নি।</div>
          ) : (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              {filtered.map((p) => (
                <ProductCard key={p.id} p={p} onAdd={add} />
              ))}
            </div>
          )}
        </section>

        <section className="panel-card p-6">
          <h2 className="-skew-x-3 font-display text-2xl uppercase text-foreground">
            রেফারেল <span className="text-brand">/</span> কাঠামো
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            প্রথম পণ্য ডেলিভারি হলেই অ্যাকাউন্ট অ্যাক্টিভ। এরপর আপনার টিমের প্রতিটি ডেলিভারি থেকে বোনাস।
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="border border-line bg-ink p-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">নিজের কেনাকাটা</p>
              <p className="mt-1 font-display text-2xl text-accent">৳{getSetting(settings, "self_cashback")}</p>
            </div>
            {levelRewards.map((l) => (
              <div key={l.level} className="border border-line bg-ink p-4">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">লেভেল {l.level}</p>
                <p className="mt-1 font-display text-2xl text-foreground">{l.label}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            সর্বনিম্ন উত্তোলন ৳{getSetting(settings, "withdrawal_min")} · ডেলিভারি চার্জ: ঢাকায় ৳
            {getSetting(settings, "delivery_charge_dhaka")}, ঢাকার বাইরে ৳
            {getSetting(settings, "delivery_charge_outside")}
          </p>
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
          src={p.image_url || "/images/p1.jpg"}
          alt={p.name}
          loading="lazy"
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
      <div className="p-4">
        <Link to="/product/$id" params={{ id: p.id }} className="font-display text-lg leading-tight text-foreground">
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
          className="clip-diag mt-3 w-full bg-brand py-2 font-display text-sm font-bold text-primary-foreground disabled:opacity-50"
        >
          {p.stock === 0 ? "স্টক নেই" : "কার্টে যোগ করুন"}
        </button>
      </div>
    </div>
  );
}
