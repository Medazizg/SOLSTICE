#!/usr/bin/env node
/**
 * Static performance budget — runs after `next build` and exits 1 on any breach.
 *   · first load  < 8 MB  (every JS/CSS/font chunk + every public/ asset the first view can
 *                          request). On-demand directories are excluded: renders/ (one room at a
 *                          time), textures/plan/ (dollhouse, lazy), textures/sky/ (LOW tier only),
 *                          fallback/ (only when WebGL fails), models/baked/ (plan bakes, lazy).
 *                          models/ + decoders/ count only when NEXT_PUBLIC_TOWER_GLB is set (and
 *                          then only the file that tier loads first: the full GLB, worst case).
 *                          Lighthouse's "total transferred" is the measured number.
 *   · hero GLB    < 4 MB  (each public/**\/*.glb)
 *   · room render: exact export size (2560×1440 still / 4096×2048 pano), JPG, < 1.5 MB / < 4 MB
 * Draw calls / triangles are runtime metrics: PerfProbe enforces them in dev and `?debug` shows them.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";

const MB = 1024 * 1024;
const BUDGET = { firstLoad: 8 * MB, glb: 4 * MB, still: 1.5 * MB, pano: 4 * MB };
const RENDER = { still: [2560, 1440], pano: [4096, 2048] };
const root = process.cwd();
const next = join(root, process.env.NEXT_DIST_DIR || ".next");
const rendersDir = join(root, "public", "renders");

/** Pixel size from a JPEG's SOF marker (no decoder needed), or null. */
function jpegSize(path) {
  const b = readFileSync(path);
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  return null;
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

if (!existsSync(next)) {
  console.error("✕ .next not found — run `next build` first.");
  process.exit(1);
}

// Route-level JS/CSS from the App Router build manifest.
const manifestPath = join(next, "app-build-manifest.json");
const buildManifest = JSON.parse(readFileSync(join(next, "build-manifest.json"), "utf8"));
const files = new Set([...(buildManifest.rootMainFiles ?? []), ...(buildManifest.polyfillFiles ?? [])]);
if (existsSync(manifestPath)) {
  const app = JSON.parse(readFileSync(manifestPath, "utf8"));
  for (const [route, list] of Object.entries(app.pages ?? {})) {
    if (route === "/page" || route === "/layout" || route.startsWith("/layout")) list.forEach((f) => files.add(f));
  }
}

let routeBytes = 0;
for (const f of files) {
  const p = join(next, f);
  if (existsSync(p)) routeBytes += statSync(p).size;
}

// Lazily loaded WebGL chunk is part of the first experience too — count every static JS/CSS/font.
const staticBytes = walk(join(next, "static"))
  .filter((p) => [".js", ".css", ".woff2", ".woff"].includes(extname(p)))
  .reduce((n, p) => n + statSync(p).size, 0);

const publicFiles = walk(join(root, "public"));
const isRender = (p) => p.startsWith(rendersDir);
const pub = (...seg) => join(root, "public", ...seg);
const LAZY = [rendersDir, pub("textures", "plan"), pub("textures", "sky"), pub("fallback"), pub("models", "baked")];
const towerGlb = process.env.NEXT_PUBLIC_TOWER_GLB ? pub(...process.env.NEXT_PUBLIC_TOWER_GLB.replace(/^\//, "").split("/")) : null;
const firstView = (p) => {
  if (LAZY.some((d) => p.startsWith(d))) return false;
  if (p.startsWith(pub("models"))) return p === towerGlb;
  if (p.startsWith(pub("decoders"))) return !!towerGlb;
  return true;
};
const publicBytes = publicFiles.filter(firstView).reduce((n, p) => n + statSync(p).size, 0);
const firstLoad = Math.max(routeBytes, staticBytes) + publicBytes;

const rows = [];
let failed = false;
const check = (label, value, max) => {
  const ok = value <= max;
  if (!ok) failed = true;
  rows.push(`${ok ? "✓" : "✕"} ${label.padEnd(26)} ${(value / MB).toFixed(2).padStart(6)} MB / ${(max / MB).toFixed(0)} MB`);
};

check("first load (upper bound)", firstLoad, BUDGET.firstLoad);
for (const glb of publicFiles.filter((p) => extname(p).toLowerCase() === ".glb")) {
  check(`glb ${glb.replace(root, "")}`, statSync(glb).size, BUDGET.glb);
}
// Deliverables live in public/renders/<line>/ (README → "Room views").
const isDeliverable = (p) => isRender(p) && /^[A-D]$/.test(relative(rendersDir, p).split(sep)[0] ?? "");
for (const img of publicFiles.filter(isDeliverable)) {
  const name = img.replace(root, "");
  const size = extname(img).toLowerCase() === ".jpg" ? jpegSize(img) : null;
  const kind = size && size[0] === RENDER.pano[0] && size[1] === RENDER.pano[1] ? "pano" : size && size[0] === RENDER.still[0] && size[1] === RENDER.still[1] ? "still" : null;
  if (!kind) {
    failed = true;
    rows.push(`✕ render ${name}: ${size ? size.join("×") : "not a JPG"} (expected 2560×1440 still or 4096×2048 pano, sRGB JPG)`);
    continue;
  }
  check(`render ${name}`, statSync(img).size, BUDGET[kind]);
}

console.log("\nSOLSTICE · performance budget (uncompressed)\n" + rows.join("\n") + "\n");
if (failed) {
  console.error("✕ Budget exceeded — build failed.");
  process.exit(1);
}
