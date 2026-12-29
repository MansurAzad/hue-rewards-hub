import { createFileRoute, Link, useNavigate, notFound } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { getProduct } from "@/lib/shop.functions";
import { isWishlisted, toggleWishlist, submitReview, deleteReview } from "@/lib/account.functions";
import { Header, Footer } from "@/components/Header";
import { useCart } from "@/lib/cart";
import { useSession } from "@/lib/use-session";
import { taka, dateBn } from "@/lib/format";
import { banglaError } from "@/lib/errors";
import { Stars } from "@/routes/index";

const productQuery = (id: string) =>
  queryOptions({
    queryKey: ["product", id],
    queryFn: () => getProduct({ data: { id } }),
    staleTime: 120_000,
  });

const SITE_URL = "https://www.cartivamartbd.com";

function absoluteImage(url: string) {
  if (!url) return SITE_URL + "/images/placeholder.svg";
  return url.startsWith("http") ? url : SITE_URL + url;
}

export const Route = createFileRoute("/product/$id")({
  loader: async ({ context, params }) => {
    const product = await context.queryClient.ensureQueryData(productQuery(params.id));
    if (!product) throw notFound();
    return product;
  },
  head: ({ loaderData: product }) => {
    if (!product)
      return {
        meta: [
          { title: "পণ্যের বিস্তারিত — Cartiva Mart" },
          { name: "description", content: "পণ্যের দাম, বিবরণ, রিভিউ দেখুন এবং ক্যাশ অন ডেলিভারিতে অর্ডার করুন।" },
        ],
      };
    const url = `${SITE_URL}/product/${product.id}`;
    const image = absoluteImage(product.image_url);
    const description = (product.description || "").trim().slice(0, 160) ||
      `${product.name} — ${taka(product.price)} টাকায় ক্যাশ অন ডেলিভারিতে অর্ডার করুন।`;
    const title = `${product.name} — ${taka(product.price)} | Cartiva Mart`;
    const jsonLd: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.name,
      description,
      image: [image],
      category: product.category,
      offers: {
        "@type": "Offer",
        url,
        priceCurrency: "BDT",
        price: Number(product.price),
        availability:
          product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      },
    };
    if (product.review_count > 0) {
      jsonLd["aggregateRating"] = {
        "@type": "AggregateRating",
        ratingValue: product.rating,
        reviewCount: product.review_count,
      };
    }
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "product" },
        { property: "og:url", content: url },
        { property: "og:image", content: image },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [{ type: "application/ld+json", children: JSON.stringify(jsonLd) }],
    };
  },
  component: ProductPage,
  errorComponent: () => <Message text="পণ্যটি লোড করা যায়নি।" />,
  notFoundComponent: () => <Message text="পণ্যটি পাওয়া যায়নি।" />,
});

function Message({ text }: { text: string }) {
  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <div className="mx-auto max-w-7xl px-5 py-16 text-center text-muted-foreground">
        {text}{" "}
        <Link to="/" className="text-brand">
          শপে ফিরে যান
        </Link>
      </div>
    </div>
  );
}

function ProductPage() {
  const { id } = Route.useParams();
  const { data: product } = useSuspenseQuery(productQuery(id));
  const { add } = useCart();
  const { user } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const checkWishlist = useServerFn(isWishlisted);
  const toggle = useServerFn(toggleWishlist);
  const postReview = useServerFn(submitReview);
  const removeReview = useServerFn(deleteReview);

  const { data: wish } = useQuery({
    queryKey: ["wishlisted", id],
    queryFn: () => checkWishlist({ data: { productId: id } }),
    enabled: !!user,
  });

  const [qty, setQty] = useState(1);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [rErr, setRErr] = useState("");
  const [rMsg, setRMsg] = useState("");

  if (!product) return <Message text="পণ্যটি পাওয়া যায়নি।" />;

  const item = {
    id: product.id,
    name: product.name,
    price: Number(product.price),
    image_url: product.image_url,
  };
  const myReview = product.reviews.find((r) => user && r.user_id === user.id);

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-5">
        <nav className="text-xs text-muted-foreground">
          <Link to="/" className="hover:text-foreground">
            শপ
          </Link>{" "}
          / <span className="text-brand">{product.category}</span> / {product.name}
        </nav>

        <div className="panel-card grid gap-0 md:grid-cols-2">
          <img
            src={product.image_url || "/images/placeholder.svg"}
            alt={product.name}
            width={1024}
            height={1024}
            fetchPriority="high"
            decoding="async"
            className="aspect-square w-full object-cover"
          />
          <div className="flex flex-col justify-center p-4 sm:p-6 md:p-10">
            <span className="font-display text-xs uppercase tracking-[0.3em] text-brand">{product.category}</span>
            <h1 className="mt-2 break-words -skew-x-3 font-display text-3xl uppercase text-foreground sm:text-4xl">{product.name}</h1>
            <p className="mt-2">
              <Stars rating={product.rating} />{" "}
              <span className="text-xs text-muted-foreground">
                {product.review_count > 0 ? `${product.rating} · ${product.review_count} রিভিউ` : "এখনো রিভিউ নেই"}
              </span>
            </p>
            <p className="mt-4 whitespace-pre-line text-muted-foreground">{product.description}</p>
            <div className="mt-5 flex items-baseline gap-3">
              <span className="font-display text-3xl text-brand">{taka(product.price)}</span>
              {product.compare_at_price ? (
                <span className="text-sm text-muted-foreground line-through">{taka(product.compare_at_price)}</span>
              ) : null}
            </div>
            <p className={`mt-2 text-sm ${product.stock === 0 ? "text-destructive" : "text-accent"}`}>
              {product.stock === 0 ? "স্টক শেষ" : `স্টকে আছে: ${product.stock} টি`}
            </p>
            <div className="mt-4 border border-line bg-ink px-4 py-3 text-sm text-muted-foreground">
              🚚 ক্যাশ অন ডেলিভারি · ঢাকায় ২৪ ঘণ্টা, সারাদেশে ২–৩ দিন
            </div>

            <div className="mt-4 flex items-center gap-2">
              <span className="text-xs uppercase text-muted-foreground">পরিমাণ</span>
              <button onClick={() => setQty(Math.max(1, qty - 1))} className="min-h-11 min-w-11 border border-line px-3 py-1">
                −
              </button>
              <span className="w-8 text-center font-display text-foreground">{qty}</span>
              <button
                onClick={() => setQty(Math.min(Math.max(product.stock, 1), qty + 1))}
                className="min-h-11 min-w-11 border border-line px-3 py-1"
              >
                +
              </button>
            </div>

            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <button
                disabled={product.stock === 0}
                onClick={() => {
                  add(item, qty);
                  navigate({ to: "/checkout" });
                }}
                className="clip-diag flex-1 -skew-x-6 bg-brand py-3.5 font-display text-lg font-bold text-primary-foreground disabled:opacity-50"
              >
                এখনই অর্ডার করুন
              </button>
              <button
                disabled={product.stock === 0}
                onClick={() => add(item, qty)}
                className="flex-1 -skew-x-6 border border-line py-3.5 font-display text-lg text-foreground disabled:opacity-50"
              >
                কার্টে যোগ করুন
              </button>
            </div>

            {user ? (
              <button
                onClick={async () => {
                  await toggle({ data: { productId: id } });
                  await qc.invalidateQueries({ queryKey: ["wishlisted", id] });
                  await qc.invalidateQueries({ queryKey: ["wishlist"] });
                }}
                className="mt-3 border border-line py-2.5 text-sm text-muted-foreground hover:text-foreground"
              >
                {wish?.saved ? "♥ উইশলিস্ট থেকে সরান" : "♡ উইশলিস্টে রাখুন"}
              </button>
            ) : (
              <Link to="/auth" className="mt-3 border border-line py-2.5 text-center text-sm text-muted-foreground">
                উইশলিস্ট ও রেফারেল বোনাসের জন্য লগইন করুন
              </Link>
            )}
          </div>
        </div>

        <section className="panel-card p-4 sm:p-6">
          <h2 className="font-display text-2xl uppercase text-foreground">রিভিউ ({product.review_count})</h2>

          {user ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setRErr("");
                setRMsg("");
                try {
                  await postReview({ data: { productId: id, rating, comment } });
                  await qc.invalidateQueries({ queryKey: ["product", id] });
                  setComment("");
                  setRMsg("আপনার রিভিউ সংরক্ষণ হয়েছে।");
                } catch (e2) {
                  setRErr(banglaError(e2, "রিভিউ দেওয়া যায়নি"));
                }
              }}
              className="mt-4 space-y-3 border-b border-line pb-5"
            >
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase text-muted-foreground">রেটিং</span>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    type="button"
                    key={n}
                    onClick={() => setRating(n)}
                    className={n <= rating ? "text-lg text-accent" : "text-lg text-muted-foreground"}
                    aria-label={`${n} স্টার`}
                  >
                    ★
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                aria-label="রিভিউ মন্তব্য"
                placeholder="পণ্যটি কেমন লাগল?"
                className="w-full resize-none border border-line bg-ink px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand"
              />
              {rErr && <p className="text-sm text-destructive">{rErr}</p>}
              {rMsg && <p className="text-sm text-accent">{rMsg}</p>}
              <div className="flex gap-2">
                <button className="clip-diag bg-brand px-5 py-2 font-display text-sm font-bold text-primary-foreground">
                  {myReview ? "রিভিউ আপডেট" : "রিভিউ দিন"}
                </button>
                {myReview && (
                  <button
                    type="button"
                    onClick={async () => {
                      await removeReview({ data: { productId: id } });
                      await qc.invalidateQueries({ queryKey: ["product", id] });
                    }}
                    className="border border-line px-4 py-2 text-sm text-destructive"
                  >
                    আমার রিভিউ মুছুন
                  </button>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">পণ্যটি ডেলিভারি পাওয়ার পরই রিভিউ দেওয়া যাবে।</p>
            </form>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">রিভিউ দিতে লগইন করুন।</p>
          )}

          <div className="mt-4 space-y-3">
            {product.reviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">এখনো কোনো রিভিউ নেই।</p>
            ) : (
              product.reviews.map((r) => (
                <div key={r.id} className="border-b border-line/40 pb-3">
                  <div className="flex items-center justify-between">
                    <p className="font-display text-foreground">{r.reviewer_name || "ক্রেতা"}</p>
                    <span className="text-[11px] text-muted-foreground">{dateBn(r.created_at)}</span>
                  </div>
                  <Stars rating={Number(r.rating)} />
                  {r.comment && <p className="mt-1 text-sm text-muted-foreground">{r.comment}</p>}
                </div>
              ))
            )}
          </div>
        </section>

        {product.related.length > 0 && (
          <section>
            <h2 className="mb-4 -skew-x-3 font-display text-2xl uppercase text-foreground">
              একই ক্যাটাগরির পণ্য <span className="text-brand">/</span>
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4">
              {product.related.map((p) => (
                <div key={p.id} className="panel-card">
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
                  <div className="p-4">
                    <Link to="/product/$id" params={{ id: p.id }} className="font-display text-foreground">
                      {p.name}
                    </Link>
                    <p className="mt-1 font-display text-lg text-brand">{taka(p.price)}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
