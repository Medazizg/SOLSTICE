#!/usr/bin/env node
/**
 * Static export for plain static hosts (Cloudflare Pages drag-and-drop, any CDN) → ./out
 *
 * `output: "export"` cannot include server route handlers, so src/app/api is moved aside for the
 * build and always restored afterwards. On a static host the appointment form has no endpoint;
 * use the normal `npm run build` (Vercel / Node) when the form must work.
 */
import { execSync } from "node:child_process";
import { existsSync, renameSync } from "node:fs";

const api = "src/app/api";
const parked = "src/.api-parked";

if (existsSync(parked)) {
  console.error(`${parked} exists — a previous static build was interrupted. Move it back to ${api} first.`);
  process.exit(1);
}

try {
  execSync("npx tsc --noEmit", { stdio: "inherit" });
} catch {
  process.exit(1);
}

const hadApi = existsSync(api);
if (hadApi) renameSync(api, parked);
let code = 0;
try {
  execSync("npx next build", { stdio: "inherit", env: { ...process.env, STATIC_EXPORT: "1", NEXT_DIST_DIR: "out" } });
} catch {
  code = 1;
} finally {
  if (hadApi) renameSync(parked, api);
}
if (code === 0) console.log("\nStatic site written to ./out");
process.exit(code);
