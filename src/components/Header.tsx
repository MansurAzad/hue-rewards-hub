import { Link, useNavigate } from "@tanstack/react-router";
import { useCart } from "@/lib/cart";
import { useSession } from "@/lib/use-session";
import { supabase } from "@/integrations/supabase/client";

export function Header() {
  const { count } = useCart();
  const { user } = useSession();
  const navigate = useNavigate();

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-ink/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-5">
        <Link to="/" className="flex items-center gap-2">
          <span className="clip-diag grid size-7 place-items-center bg-brand font-display text-lg font-bold text-ink">
            B
          </span>
          <span className="font-display text-xl tracking-wide text-foreground">
            BOLT<span className="text-brand">BASKET</span>
          </span>
        </Link>
        <nav className="ml-4 hidden items-center gap-7 font-display text-sm uppercase tracking-wide text-muted-foreground md:flex">
          <Link to="/" className="[&.active]:text-foreground hover:text-foreground">
            শপ
          </Link>
          <Link to="/dashboard" className="[&.active]:text-foreground hover:text-foreground">
            ড্যাশবোর্ড
          </Link>
          <Link to="/admin" className="[&.active]:text-foreground hover:text-foreground">
            অ্যাডমিন
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {user ? (
            <button
              onClick={signOut}
              className="hidden border border-line px-3 py-1.5 font-display text-xs uppercase tracking-wide text-muted-foreground hover:text-foreground sm:block"
            >
              সাইন আউট
            </button>
          ) : (
            <Link
              to="/auth"
              className="hidden border border-line px-3 py-1.5 font-display text-xs uppercase tracking-wide text-muted-foreground hover:text-foreground sm:block"
            >
              লগইন / রেজিস্টার
            </Link>
          )}
          <Link
            to="/cart"
            className="clip-diag bg-brand px-4 py-2 font-display text-sm font-bold tracking-wide text-primary-foreground"
          >
            কার্ট · {count}
          </Link>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-10 border-t border-line">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-5 py-6 sm:flex-row">
        <span className="font-display text-sm uppercase tracking-wide text-muted-foreground">
          BoltBasket · ক্যাশ অন ডেলিভারি · ঢাকা, বাংলাদেশ
        </span>
        <span className="font-display text-xs tracking-wide text-muted-foreground">৳ · BDT · ১০ লেভেল রেফারেল</span>
      </div>
    </footer>
  );
}
