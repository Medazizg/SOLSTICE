#!/usr/bin/env node
/**
 * PBR texture sets for the plan dollhouse → public/textures/plan/*.webp
 *
 *   node scripts/fetch-textures.mjs            (re-run any time; output is deterministic)
 *
 * Sources (all CC0, polyhaven.com — 1k JPG: diffuse, nor_gl, arm = AO/Rough/Metal packed):
 *   oak         oak_wood_planks     1.20 m tile   true albedo (floors)
 *   travertine  marble_01           1.50 m tile   true albedo (beige pitted stone tiles — Poly Haven has no
 *                                                 set literally named travertine; this is the closest look)
 *   wood        oak_veneer_01       1.83 m tile   DETAIL albedo (tinted per instance: walnut, teak, …)
 *   linen       rough_linen         0.27 m tile   DETAIL albedo (tinted per instance)
 *   plaster     plastered_wall_04   3.20 m tile   DETAIL albedo (tinted per instance)
 *   brass       — procedural brushed metal (Poly Haven has no brass/brushed-metal set)
 *   grunge      — procedural tileable fBm (large-scale roughness / dirt variation)
 *
 * DETAIL albedo = luminance only, stored LINEAR with mean 0.5, so `instanceColor × 2 × detail`
 * keeps the instance colour on average and only adds the material's grain.
 * arm is re-packed so G = roughness and B = metalness exactly as three's roughnessMap /
 * metalnessMap read them, R = AO for aoMap.
 */
import { mkdirSync, existsSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const OUT = join(process.cwd(), "public", "textures", "plan");
const CACHE = join(process.cwd(), "node_modules", ".cache", "polyhaven");
mkdirSync(OUT, { recursive: true });
mkdirSync(CACHE, { recursive: true });

const SETS = [
  { name: "oak", id: "oak_wood_planks", size: 1024, detail: false },
  { name: "travertine", id: "marble_01", size: 1024, detail: false },
  { name: "wood", id: "oak_veneer_01", size: 512, detail: true, contrast: 0.9 },
  { name: "linen", id: "rough_linen", size: 512, detail: true, contrast: 0.7 },
  { name: "plaster", id: "plastered_wall_04", size: 512, detail: true, contrast: 0.6 },
];

const MAPS = { albedo: "diff", normal: "nor_gl", arm: "arm" };

async function download(id, map) {
  const file = join(CACHE, `${id}_${map}_1k.jpg`);
  if (existsSync(file)) return readFileSync(file);
  const url = `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${id}/${id}_${map}_1k.jpg`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(file, buf);
  return buf;
}

const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

async function detailAlbedo(buf, size, contrast) {
  const { data, info } = await sharp(buf).resize(size, size).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  const lum = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const r = toLin(data[i * 3] / 255);
    const g = toLin(data[i * 3 + 1] / 255);
    const b = toLin(data[i * 3 + 2] / 255);
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sum += lum[i];
  }
  const mean = sum / n;
  const out = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, Math.max(0, 0.5 * (1 + contrast * (lum[i] / mean - 1))));
    out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = Math.round(v * 255);
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } });
}

async function save(img, name, quality) {
  const file = join(OUT, `${name}.webp`);
  await img.webp({ quality, effort: 6 }).toFile(file);
  return file;
}

// ── deterministic noise helpers (tileable) ───────────────────────────
function hash(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const s = (t) => t * t * (3 - 2 * t);
  const w = (a) => ((a % period) + period) % period;
  const a = hash(w(xi), w(yi), seed);
  const b = hash(w(xi + 1), w(yi), seed);
  const c = hash(w(xi), w(yi + 1), seed);
  const d = hash(w(xi + 1), w(yi + 1), seed);
  return a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy);
}
function fbm(u, v, base, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const p = base << o;
    sum += amp * valueNoise(u * p, v * p, p, seed + o);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Brushed brass: streaks along U. normal from streak height, roughness 0.24–0.42, metal 1. */
async function brass(size) {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    // per-row streak value + a little long-wavelength wander along the brush direction
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const streak = fbm(u * 0.02, v, 256, 2, 11) * 0.7 + fbm(u, v, 64, 3, 23) * 0.3;
      h[y * size + x] = streak;
    }
  }
  const nrm = Buffer.alloc(size * size * 3);
  const arm = Buffer.alloc(size * size * 3);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.0;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 6.0;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 3;
      nrm[i] = Math.round(((-dx / l) * 0.5 + 0.5) * 255);
      nrm[i + 1] = Math.round(((dy / l) * 0.5 + 0.5) * 255); // OpenGL (+Y)
      nrm[i + 2] = Math.round(((1 / l) * 0.5 + 0.5) * 255);
      const g = fbm(x / size, y / size, 4, 4, 41); // large blotches: fingerprints / wear
      arm[i] = 255;
      arm[i + 1] = Math.round((0.24 + 0.1 * h[y * size + x] + 0.12 * g) * 255);
      arm[i + 2] = 255;
    }
  }
  const raw = { raw: { width: size, height: size, channels: 3 } };
  await save(sharp(nrm, raw), "brass_normal", 92);
  await save(sharp(arm, raw), "brass_arm", 90);
}

/** Grunge: R = broad fBm (roughness drift), G = finer blotches (dirt/scuffs). Linear data. */
async function grunge(size) {
  const buf = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const i = (y * size + x) * 3;
      buf[i] = Math.round(fbm(u, v, 4, 5, 101) * 255);
      const blot = fbm(u, v, 16, 4, 202);
      buf[i + 1] = Math.round(Math.min(1, Math.max(0, (blot - 0.35) * 2.2)) * 255);
      buf[i + 2] = Math.round(fbm(u, v, 32, 3, 303) * 255);
    }
  }
  await save(sharp(buf, { raw: { width: size, height: size, channels: 3 } }), "grunge", 90);
}

for (const s of SETS) {
  const [albedo, normal, arm] = await Promise.all([download(s.id, MAPS.albedo), download(s.id, MAPS.normal), download(s.id, MAPS.arm)]);
  if (s.detail) await save(await detailAlbedo(albedo, s.size, s.contrast), `${s.name}_albedo`, 85);
  else await save(sharp(albedo).resize(s.size, s.size), `${s.name}_albedo`, 82);
  await save(sharp(normal).resize(s.size, s.size), `${s.name}_normal`, 90);
  // three: aoMap ← R, roughnessMap ← G, metalnessMap ← B. Poly Haven arm already matches.
  await save(sharp(arm).resize(s.size, s.size), `${s.name}_arm`, 88);
  console.log(`✓ ${s.name.padEnd(11)} ← polyhaven:${s.id}`);
}
await brass(512);
console.log("✓ brass       ← procedural");
await grunge(256);
console.log("✓ grunge      ← procedural");
