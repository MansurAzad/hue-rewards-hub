import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { lazy, useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { CartProvider } from "@/lib/cart";
import { ThemeProvider, THEME_INIT_SCRIPT } from "@/lib/theme";
import { supabase } from "@/integrations/supabase/client";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-display text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">পেজটি পাওয়া যায়নি</h2>
        <p className="mt-2 text-sm text-muted-foreground">আপনি যে পেজটি খুঁজছেন সেটি নেই বা সরিয়ে ফেলা হয়েছে।</p>
        <div className="mt-6">
          <Link
            to="/"
            className="clip-diag inline-flex items-center justify-center bg-brand px-4 py-2 font-display text-sm font-bold text-primary-foreground"
          >
            হোমে ফিরে যান
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold text-foreground">পেজটি লোড হয়নি</h1>
        <p className="mt-2 text-sm text-muted-foreground">কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="clip-diag bg-brand px-4 py-2 font-display text-sm font-bold text-primary-foreground"
          >
            আবার চেষ্টা করুন
          </button>
          <a href="/" className="border border-line px-4 py-2 text-sm text-foreground">
            হোম
          </a>
        </div>
      </div>
    </div>
  );
}

const LazyErrorComponent = lazy(() => Promise.resolve({ default: ErrorComponent }));

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Cartiva Mart — ক্যাশ অন ডেলিভারি অনলাইন শপ" },
      {
        name: "description",
        content: "বাংলাদেশের যেকোনো জায়গায় ক্যাশ অন ডেলিভারিতে কেনাকাটা করুন এবং রেফারেল থেকে আয় করুন।",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Cartiva Mart" },
      { property: "og:locale", content: "bn_BD" },
      { property: "og:image", content: "https://www.cartivamartbd.com/images/og-cartiva.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://www.cartivamartbd.com/images/og-cartiva.jpg" },
      { name: "theme-color", media: "(prefers-color-scheme: light)", content: "#f7f8fa" },
      { name: "theme-color", media: "(prefers-color-scheme: dark)", content: "#0b0f14" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Baloo+2:wght@700;800&family=Oswald:wght@500;700&family=Manrope:wght@400;600;700&family=Hind+Siliguri:wght@400;500;600;700&display=swap",
      },
      { rel: "icon", href: "/icons/cartiva-192.png?v=3", type: "image/png", sizes: "192x192" },
      { rel: "icon", href: "/favicon.ico?v=3", sizes: "any" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png?v=3" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: LazyErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="bn" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}


// PWA splash: green leaves sway, a bird flies in, lands on the branch,
// looks around, then takes off again in one soft, continuous motion,
// then the shop appears. ~3s, tap to skip, once per session, and only in
// standalone (installed app) mode or the very first visit of a session.
// Owner decision 2027-01-01: OFF by default — the shop opens directly.
// Admin Settings ("show_splash") can turn it back on; the animation code
// stays, only the default changed.
function SplashScreen() {
  // Default gone: server-rendered HTML (and no-JS visitors) never see a
  // splash covering the shop. The effect below checks the admin setting
  // first and only renders the animation when it is switched on.
  const [gone, setGone] = useState(true);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let fade: ReturnType<typeof setTimeout> | undefined;
    let done: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      // Read the toggle straight from the public settings table so an
      // admin change applies on the next visit without cache delay.
      // Missing row / any error = off (the owner's default).
      try {
        const { data, error } = await supabase
          .from("site_settings")
          .select("value")
          .eq("key", "show_splash")
          .maybeSingle();
        if (error || data?.value !== "1") return;
      } catch {
        return;
      }
      if (cancelled) return;
      let show = false;
      try {
        const standalone =
          window.matchMedia("(display-mode: standalone)").matches ||
          (window.navigator as { standalone?: boolean }).standalone === true;
        show = standalone || !sessionStorage.getItem("cartiva-splash-seen");
        sessionStorage.setItem("cartiva-splash-seen", "1");
      } catch {
        show = false;
      }
      if (!show || cancelled) return;
      setGone(false);
      fade = setTimeout(() => setFading(true), 2850);
      done = setTimeout(() => setGone(true), 3350);
    })();
    return () => {
      cancelled = true;
      if (fade) clearTimeout(fade);
      if (done) clearTimeout(done);
    };
  }, []);

  if (gone) return null;
  return (
    <>
    <noscript>
      <style>{`.cartiva-splash{display:none!important}`}</style>
    </noscript>
    <button
      type="button"
      aria-label="Splash বন্ধ করুন"
      onClick={() => setGone(true)}
      className={`cartiva-splash fixed inset-0 z-[100] flex cursor-pointer flex-col items-center justify-center bg-gradient-to-b from-[#052e16] via-[#14532d] to-[#052e16] transition-opacity duration-500 ${fading ? "pointer-events-none opacity-0" : "opacity-100"}`}
    >
      <svg viewBox="0 0 320 240" className="w-64 max-w-[78vw] overflow-visible" aria-hidden="true">
        <g className="splash-branch">
        <path d="M30 205 C100 160 190 120 300 78" stroke="#a16207" strokeWidth="9" fill="none" strokeLinecap="round" />
        <g className="splash-leaf">
          <path d="M120 158 C78 158 48 128 46 84 C92 86 120 116 120 158 Z" fill="#22c55e" />
          <path d="M52 90 C76 112 98 134 116 154" stroke="#14532d" strokeWidth="3" fill="none" />
        </g>
        <g className="splash-leaf-2">
          <path d="M215 118 C215 74 244 46 288 44 C286 90 258 118 215 118 Z" fill="#4ade80" />
          <path d="M282 50 C260 72 240 94 220 114" stroke="#14532d" strokeWidth="3" fill="none" />
        </g>
        <g className="splash-float" opacity="0.85">
          <path d="M70 120 C52 104 50 84 60 66 C78 80 82 102 70 120 Z" fill="#86efac" />
        </g>
        </g>
        <g className="splash-bird">
          <path d="M138 128 L96 152 L142 152 Z" fill="#16a34a" />
          <ellipse cx="176" cy="118" rx="42" ry="29" fill="#f8fafc" transform="rotate(-16 176 118)" />
          <g className="splash-head">
            <circle cx="214" cy="98" r="20" fill="#f8fafc" />
            <path d="M232 98 L256 106 L232 114 Z" fill="#f59e0b" />
            <circle cx="219" cy="93" r="3.6" fill="#052e16" />
          </g>
          <path className="splash-wing" d="M148 108 C166 84 198 78 216 92 C196 114 168 120 148 108 Z" fill="#22c55e" />
          <path d="M172 144 L170 158 M188 142 L188 156" stroke="#f59e0b" strokeWidth="3.4" strokeLinecap="round" />
        </g>
      </svg>
      <img
        src="/images/cartiva-logo.jpg"
        alt="Cartiva Mart"
        width={176}
        height={176}
        className="splash-name mt-1 size-40 rounded-full bg-white object-contain shadow-2xl ring-4 ring-white/30 sm:size-44"
      />
      <span className="splash-name mt-2 text-sm text-emerald-100/90">ক্যাশ অন ডেলিভারি · সারা বাংলাদেশে</span>
    </button>
    </>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event === "SIGNED_OUT") {
        // Never show the previous account's cached orders/wallet to the
        // next person who signs in on this browser.
        for (const key of ["dashboard", "addresses", "notifications", "wishlist", "order", "admin", "commission-admin"])
          queryClient.removeQueries({ queryKey: [key] });
      } else queryClient.invalidateQueries();
    });
    return () => sub.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
      <CartProvider>
        {/* Required: nested routes render here. Removing <SplashScreen />
        <Outlet /> breaks all child routes. */}
        <SplashScreen />
        <Outlet />
      </CartProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
