import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import {
  FALLBACK_SUPABASE_PUBLISHABLE_KEY,
  FALLBACK_SUPABASE_URL,
} from "./integrations/supabase/public-config";

// Security headers on every response. CSP allows exactly what the site
// uses: same-origin scripts (plus inline hydration), Google Fonts, product
// images over https (admin may paste an external image link), and Supabase
// REST/realtime. Framing is denied so the shop/admin cannot be clickjacked.
const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; "),
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const SITE_URL = "https://www.cartivamartbd.com";

function xmlEscape(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// /sitemap.xml — home + every active product, read with the publishable
// key under RLS (products are public-read). Served here so it always
// reflects the live catalogue without a rebuild.
async function sitemapResponse(): Promise<Response> {
  const base = process.env["SUPABASE_URL"] || FALLBACK_SUPABASE_URL;
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"] || FALLBACK_SUPABASE_PUBLISHABLE_KEY;
  let urls = [`  <url><loc>${SITE_URL}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`];
  try {
    const res = await fetch(
      `${base}/rest/v1/products?select=id,updated_at&is_active=eq.true&order=created_at.asc&limit=1000`,
      { headers: { apikey: key }, signal: AbortSignal.timeout(15_000) },
    );
    if (res.ok) {
      const rows = (await res.json()) as { id: string; updated_at?: string }[];
      urls = urls.concat(
        rows.map((r) => {
          const lastmod = r.updated_at ? `<lastmod>${xmlEscape(r.updated_at.slice(0, 10))}</lastmod>` : "";
          return `  <url><loc>${SITE_URL}/product/${xmlEscape(r.id)}</loc>${lastmod}<changefreq>weekly</changefreq></url>`;
        }),
      );
    }
  } catch {
    // Sitemap still serves the home URL if the catalogue read fails.
  }
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(body, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}


// /health — uptime check: one publishable-key row read proves the server
// and the database are both reachable. No data leaves (only ok/db flags),
// never cached, short timeout so a hung DB reports 503 instead of hanging.
async function healthResponse(): Promise<Response> {
  const base = process.env["SUPABASE_URL"] || FALLBACK_SUPABASE_URL;
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"] || FALLBACK_SUPABASE_PUBLISHABLE_KEY;
  let db = false;
  try {
    const res = await fetch(`${base}/rest/v1/products?select=id&limit=1`, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(5_000),
    });
    db = res.ok;
  } catch {
    db = false;
  }
  return new Response(JSON.stringify({ ok: db, db }), {
    status: db ? 200 : 503,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      if (new URL(request.url).pathname === "/health")
        return withSecurityHeaders(await healthResponse());
      if (new URL(request.url).pathname === "/sitemap.xml")
        return withSecurityHeaders(await sitemapResponse());
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const out = withSecurityHeaders(await normalizeCatastrophicSsrResponse(response));
      // Public catalogue pages are identical for every visitor (account
      // state loads client-side), so let Vercel's CDN serve them during
      // traffic spikes instead of running SSR + DB queries per visitor.
      // 60s fresh + stale-while-revalidate keeps stock/settings near-live;
      // order placement still checks stock atomically in the database.
      const path = new URL(request.url).pathname;
      // The auth page must never be served from a stale cache: an old
      // signup form (pre-captcha) kept open in a phone tab submitted to
      // the disabled direct-signup path and showed "registration closed"
      // (2027-01-01). no-store forces a fresh form on every visit.
      if (request.method === "GET" && path === "/auth") {
        const headers = new Headers(out.headers);
        headers.set("cache-control", "no-store");
        headers.set("cdn-cache-control", "no-store");
        headers.set("vercel-cdn-cache-control", "no-store");
        return new Response(out.body, { status: out.status, headers });
      }
      if (
        request.method === "GET" &&
        out.status === 200 &&
        (path === "/" || path.startsWith("/product/"))
      ) {
        const headers = new Headers(out.headers);
        headers.set(
          "cache-control",
          "public, s-maxage=60, stale-while-revalidate=300",
        );
        // Vercel rewrites Cache-Control on function responses; the CDN
        // headers are what actually make the edge cache the page.
        headers.set("cdn-cache-control", "public, s-maxage=60, stale-while-revalidate=300");
        headers.set(
          "vercel-cdn-cache-control",
          "public, s-maxage=60, stale-while-revalidate=300",
        );
        return new Response(out.body, { status: out.status, headers });
      }
      return out;
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    }
  },
};
