import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCart } from "@/lib/cart";
import { useSession } from "@/lib/use-session";
import { supabase } from "@/integrations/supabase/client";
import { getNotifications } from "@/lib/account.functions";

export function Header() {
  const { count } = useCart();
  const { user } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchNotifications = useServerFn(getNotifications);

  const { data: notifications } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => fetchNotifications(),
    enabled: !!user,
  });
  const unread = (notifications ?? []).filter((n) => !n.read_at).length;

  // Own role only: RLS lets a signed-in user read just their own user_roles
  // rows, so this never exposes anyone else's role.
  const { data: isAdmin } = useQuery({
    queryKey: ["own-is-admin", user?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user!.id)
        .eq("role", "admin")
        .maybeSingle();
      return !!data;
    },
    enabled: !!user,
  });

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-ink/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-5 px-5">
        <Link to="/" className="flex items-center gap-2">
          <span className="clip-diag grid size-7 place-items-center bg-brand font-display text-lg font-bold text-ink">
            C
          </span>
          <span className="font-display text-xl tracking-wide text-foreground">
            CARTIVA <span className="text-brand">MART</span>
          </span>
        </Link>
        <nav className="ml-2 hidden items-center gap-6 font-display text-sm uppercase tracking-wide text-muted-foreground lg:flex">
          <Link to="/" className="[&.active]:text-foreground hover:text-foreground">
            শপ
          </Link>
          <Link to="/dashboard" className="[&.active]:text-foreground hover:text-foreground">
            ড্যাশবোর্ড
          </Link>
          <Link to="/wishlist" className="[&.active]:text-foreground hover:text-foreground">
            উইশলিস্ট
          </Link>
          <Link to="/profile" className="[&.active]:text-foreground hover:text-foreground">
            প্রোফাইল
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          {user && isAdmin && (
            <Link
              to="/admin"
              className="border border-accent px-2.5 py-1.5 font-display text-xs uppercase tracking-wide text-accent hover:text-foreground"
            >
              অ্যাডমিন প্যানেল
            </Link>
          )}
          {user && (
            <Link
              to="/notifications"
              className="relative border border-line px-2.5 py-1.5 font-display text-xs uppercase text-muted-foreground hover:text-foreground"
              aria-label="নোটিফিকেশন"
            >
              🔔
              {unread > 0 && (
                <span className="absolute -right-2 -top-2 grid size-5 place-items-center rounded-full bg-accent text-[10px] font-bold text-accent-foreground">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </Link>
          )}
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
      <div className="mx-auto grid max-w-7xl gap-6 px-5 py-8 sm:grid-cols-3">
        <div>
          <p className="font-display text-lg uppercase text-foreground">Cartiva Mart</p>
          <p className="mt-2 text-sm text-muted-foreground">
            ক্যাশ অন ডেলিভারিতে কেনাকাটা এবং ৮ লেভেল পর্যন্ত রেফারেল আয়ের সুযোগ।
          </p>
        </div>
        <div className="font-display text-sm uppercase tracking-wide text-muted-foreground">
          <p className="mb-2 text-foreground">লিংক</p>
          <div className="flex flex-col gap-1.5">
            <Link to="/" className="hover:text-foreground">
              শপ
            </Link>
            <Link to="/dashboard" className="hover:text-foreground">
              ড্যাশবোর্ড
            </Link>
            <Link to="/wishlist" className="hover:text-foreground">
              উইশলিস্ট
            </Link>
            <Link to="/profile" className="hover:text-foreground">
              প্রোফাইল
            </Link>
          </div>
        </div>
        <div className="text-sm text-muted-foreground">
          <p className="mb-2 font-display uppercase text-foreground">যোগাযোগ</p>
          <p>ঢাকা, বাংলাদেশ</p>
          <p className="mt-1">৳ · BDT · ক্যাশ অন ডেলিভারি</p>
        </div>
      </div>
    </footer>
  );
}
