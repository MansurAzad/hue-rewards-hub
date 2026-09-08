import { createFileRoute, Link } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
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
      { title: "BoltBasket — ক্যাশ অন ডেলিভারিতে কেনাকাটা ও রেফারেল আয়" },
      {
        name: "description",
        content:
          "নাম, মোবাইল আর ঠিকানা দিয়েই অর্ডার করুন, পণ্য হাতে পেয়ে টাকা দিন। ১০ লেভেল পর্যন্ত রেফারেল বোনাস ওয়ালেটে জমা হয়।",
      },
      { property: "og:title", content: "BoltBasket — ক্যাশ অন ডেলিভারি অনলাইন শপ" },
      {
        property: "og:description",
        content: "অর্ডার করুন, ডেলিভারিতে টাকা দিন এবং রেফারেল থেকে আয় করুন।",
      },
    ],
  }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(productsQuery), context.queryClient.ensureQueryData(settingsQuery)]),
  component: Index,
});

function Index() {
  const { data: products } = useSuspenseQuery(productsQuery);
  const { data: settings } = useSuspenseQuery(settingsQuery);
  const { add } = useCart();
  const levelRewards = settingsToLevelRewards(settings);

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
              কার্ড লাগবে না — শুধু নাম, মোবাইল আর ঠিকানা। প্রতিটি ডেলিভারিতে ওয়ালেটে ৳১০০ ক্যাশব্যাক আর ৮ লেভেল রেফারেল
              বোনাস।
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

        <section id="products">
          <div className="mb-5 flex items-end justify-between">
            <h2 className="-skew-x-3 font-display text-3xl uppercase text-foreground">
              ট্রেন্ডিং <span className="text-brand">/</span>
            </h2>
            <span className="font-display text-sm uppercase tracking-wide text-muted-foreground">
              {products.length} টি পণ্য
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {products.map((p) => (
              <div key={p.id} className="panel-card group transition hover:border-brand/60">
                <Link to="/product/$id" params={{ id: p.id }}>
                  <img
                    src={p.image_url || "/images/p1.jpg"}
                    alt={p.name}
                    loading="lazy"
                    width={1024}
                    height={1024}
                    className="aspect-square w-full object-cover"
                  />
                </Link>
                <div className="p-4">
                  <Link
                    to="/product/$id"
                    params={{ id: p.id }}
                    className="font-display text-lg leading-tight text-foreground"
                  >
                    {p.name}
                  </Link>
                  <p className="mb-2 text-xs text-muted-foreground">{p.category}</p>
                  <div className="flex items-center gap-2">
                    <span className="font-display text-xl text-brand">{taka(p.price)}</span>
                    {p.compare_at_price ? (
                      <span className="text-xs text-muted-foreground line-through">{taka(p.compare_at_price)}</span>
                    ) : null}
                  </div>
                  <button
                    onClick={() =>
                      add({ id: p.id, name: p.name, price: Number(p.price), image_url: p.image_url })
                    }
                    className="clip-diag mt-3 w-full bg-brand py-2 font-display text-sm font-bold text-primary-foreground"
                  >
                    কার্টে যোগ করুন
                  </button>
                </div>
              </div>
            ))}
          </div>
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
        </section>
      </main>
      <Footer />
    </div>
  );
}
