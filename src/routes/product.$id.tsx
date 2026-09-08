import { createFileRoute, Link, useNavigate, notFound } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { getProduct } from "@/lib/shop.functions";
import { Header, Footer } from "@/components/Header";
import { useCart } from "@/lib/cart";
import { taka } from "@/lib/format";

const productQuery = (id: string) =>
  queryOptions({
    queryKey: ["product", id],
    queryFn: () => getProduct({ data: { id } }),
  });

export const Route = createFileRoute("/product/$id")({
  head: () => ({
    meta: [
      { title: "পণ্যের বিস্তারিত — BoltBasket" },
      { name: "description", content: "পণ্যের দাম, বিবরণ দেখুন এবং ক্যাশ অন ডেলিভারিতে অর্ডার করুন।" },
      { property: "og:title", content: "পণ্যের বিস্তারিত — BoltBasket" },
      { property: "og:description", content: "ক্যাশ অন ডেলিভারিতে অর্ডার করুন।" },
    ],
  }),
  loader: async ({ context, params }) => {
    const product = await context.queryClient.ensureQueryData(productQuery(params.id));
    if (!product) throw notFound();
    return product;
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
  const { data: product } = useSuspenseQuery(productQuery(Route.useParams().id));
  const { add } = useCart();
  const navigate = useNavigate();

  if (!product) return <Message text="পণ্যটি পাওয়া যায়নি।" />;

  const item = {
    id: product.id,
    name: product.name,
    price: Number(product.price),
    image_url: product.image_url,
  };

  return (
    <div className="min-h-screen bg-ink">
      <Header />
      <main className="mx-auto max-w-7xl px-5 py-8">
        <div className="panel-card grid gap-0 md:grid-cols-2">
          <img
            src={product.image_url || "/images/p1.jpg"}
            alt={product.name}
            width={1024}
            height={1024}
            className="aspect-square w-full object-cover"
          />
          <div className="flex flex-col justify-center p-6 md:p-10">
            <span className="font-display text-xs uppercase tracking-[0.3em] text-brand">{product.category}</span>
            <h1 className="mt-2 -skew-x-3 font-display text-4xl uppercase text-foreground">{product.name}</h1>
            <p className="mt-4 text-muted-foreground">{product.description}</p>
            <div className="mt-5 flex items-baseline gap-3">
              <span className="font-display text-3xl text-brand">{taka(product.price)}</span>
              {product.compare_at_price ? (
                <span className="text-sm text-muted-foreground line-through">{taka(product.compare_at_price)}</span>
              ) : null}
            </div>
            <div className="mt-4 border border-line bg-ink px-4 py-3 text-sm text-muted-foreground">
              🚚 ক্যাশ অন ডেলিভারি · ঢাকায় ২৪ ঘণ্টা, সারাদেশে ২–৩ দিন
            </div>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <button
                onClick={() => {
                  add(item);
                  navigate({ to: "/checkout" });
                }}
                className="clip-diag flex-1 -skew-x-6 bg-brand py-3.5 font-display text-lg font-bold text-primary-foreground"
              >
                এখনই অর্ডার করুন
              </button>
              <button
                onClick={() => add(item)}
                className="flex-1 -skew-x-6 border border-line py-3.5 font-display text-lg text-foreground"
              >
                কার্টে যোগ করুন
              </button>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
