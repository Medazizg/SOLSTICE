#!/usr/bin/env node
/**
 * Bakes the procedural dusk sky (SKY_GLSL in src/lib/atmosphere.ts) into a static equirect image
 * for the LOW tier, which draws the dome with a plain textured material instead of the shader.
 *
 *     node scripts/make-sky.mjs        → public/textures/sky/dusk.webp (2048 × 1024)
 *
 * Same maths, same constants, same UV convention as three's SphereGeometry, so the image lines up
 * with the shader pixel for pixel. Re-run it whenever SKY_HEX / FOG_HEX / SUN_* change.
 */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";

// ── keep in sync with src/lib/atmosphere.ts ──
const FOG_HEX = "#e0a66b";
const SKY_HEX = { zenith: "#0B1A3A", upper: "#3B2F5E", mid: "#7A4E6E", horizon: "#F2A65A", haze: "#E8C49A" };
const SUN_DIR = norm([-0.72, 0.035, -0.69]);
const SUN_COLOR = lin("#ffb070").map((c) => c * 1.6);

const W = 2048;
const H = 1024;

function norm(v) {
  const l = Math.hypot(...v);
  return v.map((c) => c / l);
}
/** sRGB hex → linear (what THREE.Color(hex) stores with colour management on). */
function lin(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
}
const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);

const C = { fog: lin(FOG_HEX), haze: lin(SKY_HEX.haze), horizon: lin(SKY_HEX.horizon), mid: lin(SKY_HEX.mid), upper: lin(SKY_HEX.upper), zenith: lin(SKY_HEX.zenith) };

function skyGradient(dir) {
  const h = dir[1];
  let c = mix(C.fog, C.haze, smoothstep(0.0, 0.02, h));
  c = mix(c, C.horizon, smoothstep(0.01, 0.07, h));
  c = mix(c, C.mid, smoothstep(0.05, 0.2, h));
  c = mix(c, C.upper, smoothstep(0.16, 0.42, h));
  c = mix(c, C.zenith, smoothstep(0.35, 0.85, h));
  return c;
}
function sunGlow(dir) {
  const d = Math.max(dir[0] * SUN_DIR[0] + dir[1] * SUN_DIR[1] + dir[2] * SUN_DIR[2], 0);
  const disc = smoothstep(0.99972, 0.99986, d);
  const halo = d ** 420 * 0.9 + d ** 28 * 0.22;
  return SUN_COLOR.map((c) => c * (disc * 4 + halo));
}

const px = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) {
  // three's SphereGeometry: image top row = v 0 = zenith; u wraps phi from −X.
  const theta = ((y + 0.5) / H) * Math.PI;
  for (let x = 0; x < W; x++) {
    const phi = ((x + 0.5) / W) * Math.PI * 2;
    const dir = [-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)];
    const g = skyGradient(dir);
    const s = sunGlow(dir);
    const above = dir[1] + 0.004 >= 0 ? 1 : 0;
    const i = (y * W + x) * 3;
    for (let c = 0; c < 3; c++) px[i + c] = Math.round(Math.min(1, Math.max(0, toSrgb(g[c] + s[c] * above))) * 255);
  }
}

const out = join(process.cwd(), "public", "textures", "sky", "dusk.webp");
mkdirSync(dirname(out), { recursive: true });
const info = await sharp(px, { raw: { width: W, height: H, channels: 3 } }).webp({ quality: 88, smartSubsample: true }).toFile(out);
console.log(`✓ ${out} (${W}×${H}, ${(info.size / 1024).toFixed(0)} KB)`);
