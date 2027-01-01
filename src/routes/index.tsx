import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { listProducts, getPublicCommissionSettings, getSiteSettings } from "@/lib/shop.functions";
import { Header, Footer } from "@/components/Header";
import { Stars } from "@/components/Stars";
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

const siteSettingsQuery = queryOptions({
  queryKey: ["site-settings"],
  queryFn: () => getSiteSettings(),
  staleTime: 0,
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
      { property: "og:image", content: "https://www.cartivamartbd.com/images/og-cartiva.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://www.cartivamartbd.com/images/og-cartiva.jpg" },
    ],
    links: [{ rel: "canonical", href: "https://www.cartivamartbd.com/" }],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(productsQuery),
      context.queryClient.ensureQueryData(settingsQuery),
      context.queryClient.ensureQueryData(siteSettingsQuery),
    ]),
  component: Index,
});

type Sort = "new" | "price-asc" | "price-desc" | "rating";

function Index() {
  const { data: products } = useSuspenseQuery(productsQuery);
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const { data: site } = useSuspenseQuery(siteSettingsQuery);
  const { add } = useCart();
  const navigate = useNavigate();
  const buyNow = (item: { id: string; name: string; price: number; image_url: string }) => { add(item); navigate({ to: "/checkout" }); };

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<Sort>("new");
  const [maxPrice, setMaxPrice] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  // Card view: 1 big card per row (default) or 2 per row; choice is remembered.
  const [cardView, setCardView] = useState<"1" | "2">("1");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("cartiva-card-view");
      if (saved === "1" || saved === "2") setCardView(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const chooseCardView = (v: "1" | "2") => {
    setCardView(v);
    try {
      window.localStorage.setItem("cartiva-card-view", v);
    } catch {
      /* storage unavailable */
    }
  };
  const cardGrid =
    cardView === "1"
      ? "grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3"
      : "grid grid-cols-2 items-stretch gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4";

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
      <main className="mx-auto max-w-7xl space-y-12 px-4 py-6 sm:px-5 sm:py-10">
        {site["show_hero"] === "1" && (
          <section className="panel-card relative overflow-hidden p-5 sm:p-8 md:p-12">
            <div className="absolute -right-16 bottom-0 top-0 w-2/3 -skew-x-12 bg-brand/10" />
            <div className="clip-diag absolute right-24 top-6 h-16 w-16 -skew-x-12 bg-accent" />
            <div className="relative max-w-xl">
              <p className="mb-3 font-display text-xs uppercase text-brand">সারা বাংলাদেশে ডেলিভারি</p>
              <h1 className="font-display text-3xl font-bold uppercase leading-[1.3] text-foreground sm:text-5xl sm:leading-[1.25] md:text-6xl">
                {site["hero_title"] || "পণ্য হাতে পেয়ে টাকা"}
              </h1>
              <p className="mt-4 max-w-sm text-muted-foreground">
                {site["hero_subtitle"]} {getSetting(settings, "max_levels")} লেভেল পর্যন্ত রেফারেল বোনাস ওয়ালেটে
                জমা হয় — লেভেল ১-এ ৳{getSetting(settings, "level1_fixed")}, লেভেল ২-এ ৳
                {getSetting(settings, "level2_fixed")}, লেভেল ৩-এ ৳{getSetting(settings, "level3_fixed")}।
                {freeMin > 0 ? ` ৳${freeMin}+ অর্ডারে ফ্রি ডেলিভারি।` : ""}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <a href="#products" className="clip-diag flex min-h-11 items-center bg-accent px-6 py-3 font-display font-bold text-accent-foreground">
                  এখনই কিনুন
                </a>
                <Link to="/dashboard" className="flex min-h-11 items-center border border-line px-6 py-3 font-display text-muted-foreground">
                  রেফারেল আয়
                </Link>
              </div>
            </div>
          </section>
        )}

        {site["show_featured"] === "1" && featured.length > 0 && (
          <section id="faq" className="reveal scroll-mt-24">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h2 className="type-h2 text-foreground sm:text-3xl">
                {site["featured_title"] || "ফিচার্ড"} <span className="text-brand">/</span>
              </h2>
              <CardViewToggle value={cardView} onChange={chooseCardView} />
            </div>
            <div className={cardGrid}>
              {featured.map((p, i) => (
                <ProductCard key={p.id} p={p} onAdd={add} onBuy={buyNow} showCta={site["show_cta"] !== "0"} big={cardView === "1"} priority={i === 0} />
              ))}
            </div>
          </section>
        )}

        {site["show_products"] === "1" && (
        <section id="products" className="reveal cv-auto space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="type-h2 text-foreground sm:text-4xl">
              {site["products_title"] || "সব পণ্য"} <span className="text-brand">/</span>
            </h2>
            <span className="font-display text-sm uppercase text-muted-foreground">
              {filtered.length} / {products.length} টি পণ্য
            </span>
            <CardViewToggle value={cardView} onChange={chooseCardView} />
          </div>

          <div className="panel-card grid gap-3 p-4 sm:grid-cols-2 md:grid-cols-4">
            <div className="search-expand relative w-[72%] min-w-0 focus-within:w-full md:col-span-2">
            <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">⌕</span>
            <input
              aria-label="পণ্য খুঁজুন"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="পণ্য খুঁজুন..."
              className="min-h-11 w-full min-w-0 rounded-full border border-line bg-background py-2.5 pl-9 pr-3 text-sm text-foreground outline-none focus:border-brand"
            />
            </div>
            <select
              aria-label="সাজান"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="min-h-11 w-full min-w-0 border border-line bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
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
              className="min-h-11 w-full min-w-0 border border-line bg-background px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
            />
            {site["show_group_filter"] === "1" && (
            <div className="flex flex-wrap items-center gap-2 md:col-span-4">
              <span className="text-xs text-muted-foreground">গ্রুপ:</span>
              <button
                onClick={() => setCategory("all")}
                className={`min-h-11 rounded-full border px-4 py-1.5 text-sm font-semibold ${
                  category === "all" ? "border-brand bg-brand text-primary-foreground" : "border-line text-muted-foreground"
                }`}
              >
                সব
              </button>
              {categories.map((c) => (
                <button
                  key={c}
                  onClick={() => setCategory(c)}
                  className={`min-h-11 rounded-full border px-4 py-1.5 text-sm font-semibold ${
                    category === c ? "border-brand bg-brand text-primary-foreground" : "border-line text-muted-foreground"
                  }`}
                >
                  {c}
                </button>
              ))}
              <label className="ml-auto flex min-h-11 items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={inStockOnly} onChange={(e) => setInStockOnly(e.target.checked)} />
                শুধু স্টকে আছে
              </label>
            </div>
            )}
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
            <div className={cardGrid}>
              {filtered.map((p) => (
                <ProductCard key={p.id} p={p} onAdd={add} onBuy={buyNow} showCta={site["show_cta"] !== "0"} big={cardView === "1"} />
              ))}
            </div>
          )}
        </section>
        )}
        {site["show_benefits"] === "1" && (
          <section className="reveal cv-auto">
            <h2 className="type-h2 mb-5 text-foreground sm:text-3xl">কেন আমাদের থেকে কিনবেন <span className="text-brand">/</span></h2>
            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
              {[
                ["ক্যাশ অন ডেলিভারি", "পণ্য হাতে পেয়ে তারপর টাকা দিন, আগে পেমেন্ট লাগবে না।"],
                ["সারা দেশে ডেলিভারি", "ঢাকায় ২৪ ঘণ্টা, সারাদেশে ২–৩ দিনে পৌঁছে যাবে।"],
                ["সহজ অর্ডার", "শুধু নাম, মোবাইল নম্বর আর ঠিকানা দিলেই অর্ডার হয়ে যাবে।"],
                ["রেফারেলে আয়", "বন্ধুদের রেফার করে ওয়ালেটে বোনাস জমাতে পারবেন।"],
              ].map(([t, d]) => (
                <div key={t} className="panel-card card-lift p-4 sm:p-5">
                  <p className="font-display text-base font-bold text-foreground sm:text-lg">{t}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{d}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {site["show_how_order"] === "1" && (
          <section className="reveal cv-auto">
            <h2 className="type-h2 mb-5 text-foreground sm:text-3xl">কীভাবে অর্ডার করবেন <span className="text-brand">/</span></h2>
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["১. পণ্য বেছে নিন", "পছন্দের package-এ “এখনই কিনুন” বা “কার্টে যোগ করুন” চাপুন।"],
                ["২. তথ্য দিন", "নাম, মোবাইল নম্বর আর ডেলিভারির ঠিকানা লিখুন।"],
                ["৩. হাতে পেয়ে টাকা দিন", "ডেলিভারি পাওয়ার পর নগদে মূল্য পরিশোধ করুন।"],
              ].map(([t, d]) => (
                <div key={t} className="panel-card card-lift p-4 sm:p-5">
                  <p className="font-display text-base font-bold text-foreground sm:text-lg">{t}</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{d}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {site["show_faq"] === "1" && (
          <section className="reveal cv-auto">
            <h2 className="type-h2 mb-5 text-foreground sm:text-3xl">সাধারণ প্রশ্ন <span className="text-brand">/</span></h2>
            <div className="space-y-2">
              {[
                ["ডেলিভারি পেতে কত দিন লাগবে?", "ঢাকায় সাধারণত ২৪ ঘণ্টা, ঢাকার বাইরে ২–৩ দিন।"],
                ["টাকা কখন দিতে হবে?", "পণ্য হাতে পাওয়ার পর ক্যাশ অন ডেলিভারিতে টাকা দেবেন।"],
                ["অর্ডার করতে কি অ্যাকাউন্ট লাগবে?", "হ্যাঁ, ছোট্ট একটি অ্যাকাউন্ট লাগবে — ইমেইল যাচাই ছাড়াই সহজ যোগফল দিয়ে এক মিনিটে খোলা যায়। এতে অর্ডার ট্র্যাক ও রেফারেল আয় দুটোই পাবেন।"],
                ["ডেলিভারি চার্জ কত?", "checkout-এ ঠিকানা অনুযায়ী ডেলিভারি চার্জ দেখানো হবে।"],
              ].map(([q, a]) => (
                <details key={q} className="panel-card card-lift p-4 sm:p-5">
                  <summary className="flex min-h-11 cursor-pointer items-center font-display font-semibold text-foreground">{q}</summary>
                  <p className="mt-1 text-sm text-muted-foreground">{a}</p>
                </details>
              ))}
            </div>
          </section>
        )}

      </main>
      {site["show_footer"] === "1" && <Footer />}
    </div>
  );
}

function CardViewToggle({
  value,
  onChange,
}: {
  value: "1" | "2";
  onChange: (v: "1" | "2") => void;
}) {
  const btn = (v: "1" | "2", label: string) => (
    <button
      type="button"
      aria-pressed={value === v}
      aria-label={label}
      onClick={() => onChange(v)}
      className={`flex min-h-11 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition ${
        value === v
          ? "bg-brand text-primary-foreground"
          : "text-muted-foreground hover:text-foreground"
      }`}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        {v === "1" ? (
          <rect x="2" y="2" width="12" height="12" rx="2" />
        ) : (
          <>
            <rect x="1.5" y="2" width="6" height="12" rx="1.5" />
            <rect x="8.5" y="2" width="6" height="12" rx="1.5" />
          </>
        )}
      </svg>
      {label}
    </button>
  );
  return (
    <div
      role="group"
      aria-label="কার্ড দেখার ধরন"
      className="flex shrink-0 items-center gap-1 rounded-full border border-line bg-panel p-1"
    >
      {btn("1", "১টি করে")}
      {btn("2", "২টি করে")}
    </div>
  );
}

function ProductCard({
  p,
  onAdd,
  onBuy,
  showCta,
  big = false,
  priority = false,
}: {
  p: Awaited<ReturnType<typeof listProducts>>[number];
  onAdd: (item: { id: string; name: string; price: number; image_url: string }) => void;
  onBuy: (item: { id: string; name: string; price: number; image_url: string }) => void;
  showCta: boolean;
  // 1-column view: big image + minimum detail only (name, price, stock);
  // full details live on the product page.
  big?: boolean;
  // First featured card is the homepage LCP image: load it eagerly at high
  // priority; every other card image stays lazy.
  priority?: boolean;
}) {
  return (
    <div className="panel-card card-lift group flex h-full flex-col overflow-hidden hover:border-brand/60">
      <Link to="/product/$id" params={{ id: p.id }} className="relative block shrink-0">
        <img
          src={p.image_url || "/images/placeholder.svg"}
          alt={p.name}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          width={1024}
          height={1024}
          className={`w-full bg-white object-contain ${big ? "aspect-[4/3]" : "aspect-square"}`}
        />
        {p.stock === 0 && (
          <span className="absolute left-2 top-2 rounded-full bg-destructive px-2.5 py-1 text-xs font-bold text-destructive-foreground">
            স্টক নেই
          </span>
        )}
        {p.stock > 0 && p.stock <= 5 && (
          <span className="absolute left-2 top-2 rounded-full bg-accent px-2.5 py-1 text-xs font-bold text-accent-foreground">
            মাত্র {p.stock} টি
          </span>
        )}
      </Link>
      <div className={`flex flex-1 flex-col ${big ? "p-4 sm:p-5" : "p-3 sm:p-4"}`}>
        <Link
          to="/product/$id"
          params={{ id: p.id }}
          className={`line-clamp-2 break-words font-display font-semibold leading-snug text-foreground ${
            big ? "text-lg sm:text-xl" : "min-h-[2.75rem] text-[0.9375rem] sm:text-base"
          }`}
        >
          {p.name}
        </Link>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{p.category}</p>
        {big && (
          <p className={`mt-1.5 text-sm font-semibold ${p.stock > 0 ? "text-success" : "text-destructive"}`}>
            {p.stock > 0 ? `স্টকে আছে: ${p.stock} টি` : "স্টক নেই"}
          </p>
        )}
        {p.review_count > 0 && (
          <p className="mt-1">
            <Stars rating={p.rating} />{" "}
            <span className="text-xs text-muted-foreground">({p.review_count})</span>
          </p>
        )}
        <div className="mt-auto flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pt-2">
          <span className={`font-display font-bold tabular-nums text-brand ${big ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl"}`}>{taka(p.price)}</span>
          {p.compare_at_price ? (
            <span className="text-xs tabular-nums text-muted-foreground line-through">{taka(p.compare_at_price)}</span>
          ) : null}
        </div>
        {showCta && (
          <div className={`mt-3 grid gap-2 ${big ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-2"}`}>
            <button
              disabled={p.stock === 0}
              onClick={() => onBuy({ id: p.id, name: p.name, price: Number(p.price), image_url: p.image_url })}
              className="btn-primary w-full px-2 text-sm sm:order-2"
            >
              {p.stock === 0 ? "স্টক নেই" : "এখনই কিনুন"}
            </button>
            <button
              disabled={p.stock === 0}
              onClick={() => onAdd({ id: p.id, name: p.name, price: Number(p.price), image_url: p.image_url })}
              className="btn-secondary w-full px-2 text-sm sm:order-1"
            >
              {p.stock === 0 ? "স্টক নেই" : "কার্টে যোগ করুন"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
