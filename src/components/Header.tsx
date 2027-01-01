import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCart } from "@/lib/cart";
import { useSession } from "@/lib/use-session";
import { supabase } from "@/integrations/supabase/client";
import { getNotifications } from "@/lib/account.functions";
import { listProducts } from "@/lib/shop.functions";
import { taka } from "@/lib/format";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTheme } from "@/lib/theme";

// Wordmark in the style of the owner's logo: dark-green bold "Cartiva"
// beside white "Mart" on a green rounded pill with a cart.
export function Wordmark({ className = "text-xl sm:text-2xl" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap font-extrabold leading-none ${className}`}
      style={{ fontFamily: "'Baloo 2','Hind Siliguri',sans-serif" }}
    >
      <span className="text-[#065f2e] dark:text-[#4ade80]">Cartiva</span>
      <span className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-[#16a34a] to-[#15803d] px-2 py-1 italic text-white shadow-sm">
        Mart
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[0.85em]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9" cy="20" r="1.6" fill="currentColor" stroke="none" />
          <circle cx="17" cy="20" r="1.6" fill="currentColor" stroke="none" />
          <path d="M2 3h3l2.6 12.5a1.5 1.5 0 0 0 1.5 1.2h7.9a1.5 1.5 0 0 0 1.5-1.2L20.5 7H6" />
        </svg>
      </span>
    </span>
  );
}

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
        .in("role", ["admin", "staff"])
        .maybeSingle();
      return !!data;
    },
    enabled: !!user,
    // Role rarely changes within a session; a page reload refetches it.
    staleTime: Infinity,
  });

  // Drawer: lock page scroll, close on Escape, and manage focus like a
  // modal — remember what was focused, move focus to the close button,
  // trap Tab inside the drawer, and restore focus on close.
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        return;
      }
      if (e.key !== "Tab" || !drawerRef.current) return;
      const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !drawerRef.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !drawerRef.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      previouslyFocused?.focus();
    };
  }, [menuOpen]);

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <header className="glass-header sticky top-0 z-50 border-b border-line shadow-[0_1px_8px_oklch(0.2_0.02_260/0.06)]">
      <div className="mx-auto flex h-[4.25rem] max-w-7xl items-center gap-1.5 px-2.5 min-[400px]:gap-2 min-[400px]:px-3 sm:h-20 sm:gap-5 sm:px-5">
        <Link to="/" className="flex min-w-0 shrink-0 items-center gap-2" aria-label="Cartiva Mart — হোম">
          <img
            src="/images/cartiva-logo.jpg"
            alt=""
            width={56}
            height={56}
            className="hidden size-12 shrink-0 rounded-full bg-white object-contain shadow-sm ring-1 ring-line sm:block lg:size-14"
          />
          <Wordmark className="text-lg min-[400px]:text-xl sm:text-2xl" />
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
              প্যানেল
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
          ) : null}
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
            aria-label={`কার্ট (${count})`}
            className="btn-primary relative min-h-11 min-w-11 px-2 py-2 text-sm sm:px-4"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="sm:hidden">
              <circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" />
              <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
            </svg>
            <span className="hidden sm:inline">কার্ট</span>
            <span className="ml-1 rounded-full bg-white px-1.5 text-xs font-bold text-black">{count}</span>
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
      {menuOpen &&
        createPortal(
        <div ref={drawerRef} className="fixed inset-0 z-[90] lg:hidden" role="dialog" aria-modal="true" aria-label="মেনু">
          <button
            aria-label="মেনু বন্ধ করুন"
            onClick={() => setMenuOpen(false)}
            className="backdrop-in absolute inset-0 h-full w-full bg-black/50"
          />
          <nav className="drawer-grow absolute right-0 top-0 flex h-dvh w-[88vw] max-w-sm flex-col overflow-y-auto overscroll-contain border-l border-line bg-panel pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="sticky top-0 flex items-center justify-between border-b border-line bg-panel px-4 py-3">
<Wordmark className="text-xl" />
              <button
                ref={closeBtnRef}
                onClick={() => setMenuOpen(false)}
                aria-label="বন্ধ করুন"
                className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line text-lg text-foreground"
              >
                ✕
              </button>
            </div>

            <div className="px-4 py-3">
              {user ? (
                <div className="mb-4 rounded-2xl border border-line bg-background/60 p-3">
                  <p className="text-sm text-muted-foreground">স্বাগতম</p>
                  <p className="truncate text-base font-bold text-foreground">
                    {(user.user_metadata?.["full_name"] as string | undefined) || user.email}
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Link to="/dashboard" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center justify-center rounded-xl border border-line px-2 text-sm font-semibold text-foreground [&.active]:border-brand [&.active]:text-brand">ড্যাশবোর্ড</Link>
                    <Link to="/profile" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center justify-center rounded-xl border border-line px-2 text-sm font-semibold text-foreground [&.active]:border-brand [&.active]:text-brand">প্রোফাইল</Link>
                    <Link to="/wishlist" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center justify-center rounded-xl border border-line px-2 text-sm font-semibold text-foreground [&.active]:border-brand [&.active]:text-brand">উইশলিস্ট</Link>
                    <Link to="/notifications" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center justify-center rounded-xl border border-line px-2 text-sm font-semibold text-foreground [&.active]:border-brand [&.active]:text-brand">নোটিফিকেশন{unread > 0 ? ` (${unread})` : ""}</Link>
                    {isAdmin && (
                      <Link to="/admin" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center justify-center rounded-xl border border-accent px-2 text-sm font-semibold text-accent [&.active]:bg-accent [&.active]:text-accent-foreground">প্যানেল</Link>
                    )}
                    <button
                      onClick={() => { setMenuOpen(false); void signOut(); }}
                      className="flex min-h-11 items-center justify-center rounded-xl border border-line px-2 text-sm font-semibold text-muted-foreground"
                    >
                      লগআউট
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mb-4 rounded-2xl border border-line bg-background/60 p-3">
                  <p className="text-base font-bold text-foreground">আপনার অ্যাকাউন্ট</p>
                  <p className="mt-1 text-sm text-muted-foreground">অর্ডার ও রেফারেল আয় দেখতে লগইন করুন, নতুন হলে সাইন আপ করুন।</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Link to="/auth" search={{ mode: "login" }} onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center justify-center rounded-xl border border-brand px-2 text-sm font-bold text-brand [&.active]:bg-brand [&.active]:text-white">লগইন</Link>
                    <Link to="/auth" search={{ mode: "signup" }} onClick={() => setMenuOpen(false)} className="btn-primary flex min-h-11 items-center justify-center px-2 text-sm">সাইন আপ</Link>
                  </div>
                </div>
              )}

              <p className="mb-1 font-display text-sm font-bold uppercase text-brand">মেনু</p>
              <Link to="/" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground [&.active]:font-bold [&.active]:text-brand">হোম / সব পণ্য</Link>
              <Link to="/cart" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground [&.active]:font-bold [&.active]:text-brand">কার্ট{count > 0 ? ` (${count})` : ""}</Link>
              <Link to="/checkout" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground [&.active]:font-bold [&.active]:text-brand">চেকআউট</Link>

              <p className="mb-2 mt-5 font-display text-sm font-bold uppercase text-brand">প্যাকেজ</p>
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
                    <img src={x.image_url || "/images/placeholder.svg"} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg bg-white object-contain" />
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
                    <img src={x.image_url || "/images/placeholder.svg"} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg bg-white object-contain" />
                    <span className="min-w-0 flex-1 break-words text-sm leading-snug text-foreground">{x.name}</span>
                    <span className="shrink-0 font-display text-sm font-bold tabular-nums text-brand">{taka(x.price)}</span>
                  </Link>
                ))
              )}

              <p className="mb-1 mt-5 font-display text-sm font-bold uppercase text-brand">সেটিংস ও সাহায্য</p>
              <button
                onClick={toggleTheme}
                aria-label={theme === "dark" ? "Light mode চালু করুন" : "Dark mode চালু করুন"}
                className="flex min-h-11 w-full items-center justify-between border-b border-line/50 text-left font-display uppercase text-muted-foreground"
              >
                <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
                <span aria-hidden="true">{theme === "dark" ? "☀" : "☾"}</span>
              </button>
              <a href="/#faq" onClick={() => setMenuOpen(false)} className="flex min-h-11 items-center border-b border-line/50 font-display uppercase text-muted-foreground">
                সাধারণ প্রশ্ন / সাহায্য
              </a>
              <p className="py-3 text-sm text-muted-foreground">
                যোগাযোগ: ঢাকা, বাংলাদেশ · ক্যাশ অন ডেলিভারি, সারা বাংলাদেশে
              </p>
            </div>
          </nav>
        </div>,
        document.body,
        )}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-10 border-t border-line">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 sm:grid-cols-3 sm:px-5">
        <div>
          <img src="/images/cartiva-logo.jpg" alt="Cartiva Mart logo" width={120} height={120} loading="lazy" className="size-28 rounded-full bg-white object-contain shadow-sm ring-1 ring-line" />
          <p className="mt-3"><Wordmark className="text-xl" /></p>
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
