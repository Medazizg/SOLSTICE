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
  // `npm run build:static` → plain HTML/JS in ./out for static hosts (Cloudflare Pages, any CDN).
  // build-static.mjs type-checks first with the API route in place; Next's own check is skipped
  // here because other dist dirs' generated types still reference the parked route.
  ...(process.env.STATIC_EXPORT
    ? { output: "export" as const, images: { unoptimized: true }, trailingSlash: true, typescript: { ignoreBuildErrors: true } }
    : {}),
};

export default nextConfig;
