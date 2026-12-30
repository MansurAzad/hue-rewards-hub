import { defineConfig, type Plugin } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";
// @ts-expect-error plain .mjs data module without type declarations
import { BRAND_ASSETS } from "./scripts/brand-assets.mjs";

// Emits the brand icon/social images (stored as base64 text in
// scripts/brand-assets.mjs) as real binary files in the build output,
// and serves them in dev. Paths: /icons/*.png, /images/og-cartiva.jpg,
// /favicon.ico, /images/cartiva-logo.jpg — the owner's Cartiva Mart logo.
function brandAssetsPlugin(): Plugin {
  const assets = BRAND_ASSETS as Record<string, string>;
  return {
    name: "cartiva-brand-assets",
    generateBundle() {
      for (const [fileName, b64] of Object.entries(assets)) {
        this.emitFile({ type: "asset", fileName, source: Buffer.from(b64, "base64") });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = ((req.url ?? "").split("?")[0] ?? "").replace(/^\//, "");
        const b64 = assets[path];
        if (!b64) return next();
        res.setHeader(
          "Content-Type",
          path.endsWith(".ico") ? "image/x-icon" : path.endsWith(".jpg") ? "image/jpeg" : "image/png",
        );
        res.end(Buffer.from(b64, "base64"));
      });
    },
  };
}

// CARTIVA MART build configuration.
// TanStack Start (SSR) + React + Tailwind CSS, deployed through Nitro so the
// same build can run on standard hosting (for example Vercel or a Node server).
export default defineConfig({
  plugins: [
    brandAssetsPlugin(),
    tsConfigPaths(),
    tailwindcss(),
    tanstackStart({
      // Redirect TanStack Start's bundled server entry to src/server.ts
      // (our SSR error wrapper).
      server: { entry: "server" },
    }),
    viteReact(),
    nitro(),
  ],
});
