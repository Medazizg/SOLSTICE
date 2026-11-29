#!/usr/bin/env node
/**
 * Static export for Cloudflare Pages (or any static host) → ./out
 *
 * The Next API route (`route.server.ts`) is skipped by pageExtensions in static mode; on
 * Cloudflare, functions/api/appointment.ts serves /api/appointment instead. Both share
 * src/lib/appointment.ts. Type-checks first (Next's own check is off for the export, see
 * next.config.ts).
 *
 * With output: "export", Next writes the finished site to distDir (so NEXT_DIST_DIR=out) but
 * still uses .next for its intermediate build. An existing Node build in .next is set aside and
 * restored afterwards, so `npm run build:static` never breaks a later `npm start`.
 */
import { execSync } from "node:child_process";
import { existsSync, renameSync, rmSync } from "node:fs";

const run = (cmd, env = {}) => execSync(cmd, { stdio: "inherit", env: { ...process.env, ...env } });

const node = ".next";
const parked = ".next-node-parked";

if (existsSync(parked)) {
  console.error(`${parked} exists: a previous static build was interrupted. Rename it back to ${node} (or delete it) first.`);
  process.exit(1);
}

let code = 0;
const hadNode = existsSync(node);
try {
  run("node scripts/copy-decoders.mjs");
  run("npx tsc --noEmit");
  if (hadNode) renameSync(node, parked);
  run("npx next build", { STATIC_EXPORT: "1", NEXT_DIST_DIR: "out" });
  if (!existsSync("out/index.html")) throw new Error("export finished without out/index.html");
} catch (err) {
  if (err instanceof Error && !("status" in err)) console.error(err.message);
  code = 1;
} finally {
  if (hadNode) {
    rmSync(node, { recursive: true, force: true });
    renameSync(parked, node);
  }
}
if (code === 0) console.log("\nStatic site written to ./out");
process.exit(code);
