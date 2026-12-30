import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCart } from "@/lib/cart";
import { useSession } from "@/lib/use-session";
import { supabase } from "@/integrations/supabase/client";
import { getNotifications } from "@/lib/account.functions";
import { listProducts } from "@/lib/shop.functions";
import { taka } from "@/lib/format";
import { useState } from "react";
import { useTheme } from "@/lib/theme";

export function Header() {
  const { count } = useCart();
  const { user } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const fetchNotifications = useServerFn(getNotifications);
  const [menuOpen, setMenuOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();

  const { data: notifications } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => fetchNotifications(),
    enabled: !!user,
    staleTime: 30_000,
  });
  const unread = (notifications ?? []).filter((n) => !n.read_at).length;

  // Drawer product list (packages + singles), loaded when the menu opens.
  const fetchProducts = useServerFn(listProducts);
  const { data: menuProducts } = useQuery({
    queryKey: ["products"],
    queryFn: () => fetchProducts(),
    enabled: menuOpen,
    staleTime: 60_000,
  });
  const packages = (menuProducts ?? []).filter((x) => (x.category ?? "").toLowerCase() === "package");
  const singles = (menuProducts ?? []).filter((x) => (x.category ?? "").toLowerCase() !== "package");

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
    // Role rarely changes within a session; a page reload refetches it.
    staleTime: Infinity,
  });

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-panel/90 shadow-[0_1px_8px_oklch(0.2_0.02_260/0.06)] backdrop-blur">
      <div className="mx-auto flex h-[4.25rem] max-w-7xl items-center gap-2 px-3 sm:h-20 sm:gap-5 sm:px-5">
        <Link to="/" className="flex min-w-0 shrink-0 items-center gap-2" aria-label="Cartiva Mart — হোম">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand to-accent shadow-sm sm:size-12">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="sm:size-7">
              <path d="M3 4h2.2l2.1 10.2a1.8 1.8 0 0 0 1.76 1.43h7.9a1.8 1.8 0 0 0 1.75-1.36L20.3 8H6" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="9.6" cy="20" r="1.6" fill="#fff" />
              <circle cx="17.4" cy="20" r="1.6" fill="#fff" />
            </svg>
          </span>
          <span
            className="whitespace-nowrap text-lg font-bold uppercase leading-none text-foreground sm:text-2xl"
            style={{ fontFamily: "'Oswald','Hind Siliguri',sans-serif", letterSpacing: "0.04em" }}
          >
            Cartiva <span className="text-brand">Mart</span>
          </span>
        </Link>
        <nav className="ml-2 hidden items-center gap-6 font-display text-sm uppercase text-muted-foreground lg:flex">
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
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3">
          {user && isAdmin && (
            <Link
              to="/admin"
              className="hidden min-h-11 items-center border border-accent px-2.5 py-1.5 font-display text-xs uppercase text-accent hover:text-foreground sm:flex"
            >
              অ্যাডমিন প্যানেল
            </Link>
          )}
          {user && (
            <Link
              to="/notifications"
              className="relative hidden min-h-11 min-w-11 items-center justify-center border border-line px-2.5 py-1.5 font-display text-xs uppercase text-muted-foreground hover:text-foreground sm:flex"
              aria-label="নোটিফিকেশন"
            >
              🔔
              {unread > 0 && (
                <span className="absolute -right-2 -top-2 grid size-5 place-items-center rounded-full bg-accent text-xs font-bold text-accent-foreground">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </Link>
          )}
          {user ? (
            <button
              onClick={signOut}
              className="hidden min-h-11 items-center border border-line px-3 py-1.5 font-display text-xs uppercase text-muted-foreground hover:text-foreground sm:flex"
            >
              সাইন আউট
            </button>
          ) : (
            <Link
              to="/auth"
              className="hidden min-h-11 items-center border border-line px-3 py-1.5 font-display text-xs uppercase text-muted-foreground hover:text-foreground sm:flex"
            >
              লগইন / রেজিস্টার
            </Link>
          )}
          <button
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Light mode চালু করুন" : "Dark mode চালু করুন"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line text-foreground hover:text-brand"
          >
            {theme === "dark" ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
            )}
          </button>
          <Link
            to="/cart"
            className="btn-primary min-h-11 px-2 py-2 text-sm sm:px-4"
          >
            কার্ট <span className="ml-1 rounded-full bg-white px-1.5 text-xs text-black">{count}</span>
          </Link>
          <button
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-label="মেনু"
          className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line text-lg text-foreground lg:hidden"
        >
            {menuOpen ? "✕" : "☰"}
          </button>
        </div>
      </div>
      {menuOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="মেনু">
          <button
            aria-label="মেনু বন্ধ করুন"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 h-full w-full bg-black/50"
          />
          <nav className="absolute right-0 top-0 flex h-full w-[86vw] max-w-sm flex-col overflow-y-auto border-l border-line bg-panel shadow-2xl">
            <div className="sticky top-0 flex items-center justify-between border-b border-line bg-panel px-4 py-3">
              <span className="text-lg font-bold uppercase leading-none text-foreground" style={{ fontFamily: "'Oswald','Hind Siliguri',sans-serif", letterSpacing: "0.04em" }}>
                Cartiva <span className="text-brand">Mart</span>
              </span>
              <button
                onClick={() => setMenuOpen(false)}
                aria-label="বন্ধ করুন"
                className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line text-lg text-foreground"
              >
                ✕
              </button>
            </div>

            <div className="px-4 py-3">
              <p className="mb-2 font-display text-sm font-bold uppercase text-brand">প্যাকেজ</p>
              {packages.length === 0 ? (
                <p className="py-2 text-sm text-muted-foreground">লোড হচ্ছে...</p>
              ) : (
                packages.map((x) => (
                  <Link
                    key={x.id}
                    to="/product/$id"
                    params={{ id: x.id }}
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-11 items-center gap-3 border-b border-line/50 py-2"
                  >
                    <img src={x.image_url || "/images/p1.jpg"} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg bg-white object-contain" />
                    <span className="min-w-0 flex-1 break-words text-sm leading-snug text-foreground">{x.name}</span>
                    <span className="shrink-0 font-display text-sm font-bold tabular-nums text-brand">{taka(x.price)}</span>
                  </Link>
                ))
              )}

              <p className="mb-2 mt-5 font-display text-sm font-bold uppercase text-brand">সিঙ্গেল পণ্য</p>
              {singles.length === 0 ? (
                <p className="py-2 text-sm text-muted-foreground">{menuProducts ? "কোনো সিঙ্গেল পণ্য নেই।" : "লোড হচ্ছে..."}</p>
              ) : (
                singles.map((x) => (
                  <Link
                    key={x.id}
                    to="/product/$id"
                    params={{ id: x.id }}
                    onClick={() => setMenuOpen(false)}
                    className="flex min-h-11 items-center gap-3 border-b border-line/50 py-2"
                  >
                    <img src={x.image_url || "/images/p1.jpg"} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg bg-white object-contain" />
                    <span className="min-w-0 flex-1 break-words text-sm leading-snug text-foreground">{x.name}</span>
                    <span className="shrink-0 font-display text-sm font-bold tabular-nums text-brand">{taka(x.price)}</span>
                  </Link>
                ))
              )}

              <p className="mb-1 mt-5 font-display text-sm font-bold uppercase text-brand">মেনু</p>
              <Link to="/" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground [&.active]:text-foreground">হোম / শপ</Link>
              <Link to="/cart" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground [&.active]:text-foreground">কার্ট{count > 0 ? ` (${count})` : ""}</Link>
              <Link to="/dashboard" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground [&.active]:text-foreground">ড্যাশবোর্ড</Link>
              <Link to="/wishlist" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground [&.active]:text-foreground">উইশলিস্ট</Link>
              <Link to="/profile" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground [&.active]:text-foreground">প্রোফাইল</Link>
              {user && (
                <Link to="/notifications" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground [&.active]:text-foreground">
                  নোটিফিকেশন{unread > 0 ? ` (${unread})` : ""}
                </Link>
              )}
              {user && isAdmin && (
                <Link to="/admin" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-accent">অ্যাডমিন প্যানেল</Link>
              )}
              {user ? (
                <button
                  onClick={() => { setMenuOpen(false); void signOut(); }}
                  className="flex min-h-11 w-full items-center text-left font-display uppercase text-muted-foreground"
                >
                  সাইন আউট
                </button>
              ) : (
                <Link to="/auth" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center font-display uppercase text-brand">
                  লগইন / রেজিস্টার
                </Link>
              )}
            </div>
          </nav>
        </div>
      )}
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
        <div className="font-display text-sm uppercase text-muted-foreground">
          <p className="mb-2 text-foreground">লিংক</p>
          <div className="flex flex-col gap-1.5">
            <Link to="/" className="flex min-h-11 items-center hover:text-foreground sm:min-h-0">
              শপ
            </Link>
            <Link to="/dashboard" className="flex min-h-11 items-center hover:text-foreground sm:min-h-0">
              ড্যাশবোর্ড
            </Link>
            <Link to="/wishlist" className="flex min-h-11 items-center hover:text-foreground sm:min-h-0">
              উইশলিস্ট
            </Link>
            <Link to="/profile" className="flex min-h-11 items-center hover:text-foreground sm:min-h-0">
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
