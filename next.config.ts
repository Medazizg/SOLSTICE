import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Pin the workspace root (a stray lockfile in the user folder would otherwise be picked).
  outputFileTracingRoot: process.cwd(),
  // three ships modern ESM; transpiling keeps one copy of three across drei/postprocessing.
  transpilePackages: ["three"],
  poweredByHeader: false,
  // The whole stylesheet is ~11 KB: inline it into the HTML so first paint (and the LCP text)
  // doesn't wait for a render-blocking CSS round trip, which costs ~0.7 s on a slow mobile link.
  experimental: { inlineCss: true },
  // Lets a dev server run beside a production build without sharing (and corrupting) one .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Server-only files (`route.server.ts`) are routed on Node builds only. The static export
  // (`npm run build:static` → ./out for Cloudflare Pages) leaves them out; there the Pages Function
  // in functions/ answers the same paths. build-static.mjs exports to ./out (distDir
  // is the export target in this mode) and runs tsc itself, since Next's check would emit types
  // into the export.
  pageExtensions: process.env.STATIC_EXPORT ? ["tsx", "ts", "jsx", "js"] : ["tsx", "ts", "jsx", "js", "server.ts"],
  ...(process.env.STATIC_EXPORT
    ? { output: "export" as const, images: { unoptimized: true }, trailingSlash: true, typescript: { ignoreBuildErrors: true } }
    : {}),
};

export default nextConfig;
