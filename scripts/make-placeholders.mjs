#!/usr/bin/env node
/**
 * Generates placeholder room views (gradient SVGs) into public/renders/placeholder/.
 *   · equirect panoramas are 2:1 (4096×2048) with a horizon line + 30° yaw grid so
 *     orientation and hotspot placement can be checked before real renders exist.
 *   · flat stills are 16:9 (2400×1350).
 * Replace with real renders by pointing src in src/data/roomViews.ts at .jpg/.webp files.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = join(process.cwd(), "public", "renders", "placeholder");
mkdirSync(out, { recursive: true });

const PALETTES = {
  living: ["#0f1824", "#3a2f2a", "#c98a5a", "#2a211c"],
  terrace: ["#0b1422", "#283447", "#e0a16a", "#1c2a33"],
  primary: ["#14161c", "#3a3330", "#b88a63", "#221c18"],
  bath: ["#15181c", "#4a4642", "#d6cbbb", "#2b2724"],
  bedroom2: ["#12161d", "#33343a", "#9fb2c4", "#1f2024"],
};

function equirect(id, title, [sky, mid, glow, floor]) {
  const W = 4096;
  const H = 2048;
  const grid = [];
  for (let i = 0; i <= 12; i++) {
    const x = (i / 12) * W;
    grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#ffffff" stroke-opacity="${i % 3 === 0 ? 0.14 : 0.06}" stroke-width="2"/>`);
    if (i < 12) grid.push(`<text x="${x + 18}" y="${H / 2 - 22}" font-family="Georgia, serif" font-size="34" fill="#ffffff" fill-opacity="0.35">${i * 30}°</text>`);
  }
  for (const f of [0.25, 0.75]) grid.push(`<line x1="0" y1="${H * f}" x2="${W}" y2="${H * f}" stroke="#ffffff" stroke-opacity="0.05" stroke-width="2"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="v" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${sky}"/><stop offset="0.46" stop-color="${mid}"/>
      <stop offset="0.5" stop-color="${glow}"/><stop offset="0.54" stop-color="${mid}"/><stop offset="1" stop-color="${floor}"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.25" cy="0.5" r="0.22"><stop offset="0" stop-color="${glow}" stop-opacity="0.75"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#v)"/>
  <rect width="${W}" height="${H}" fill="url(#sun)"/>
  <rect x="${W * 0.08}" y="${H * 0.3}" width="${W * 0.34}" height="${H * 0.34}" fill="#ffffff" fill-opacity="0.05" stroke="#ffffff" stroke-opacity="0.18" stroke-width="3"/>
  ${grid.join("\n  ")}
  <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#C9A227" stroke-opacity="0.6" stroke-width="3"/>
  <text x="${W / 2}" y="${H * 0.42}" text-anchor="middle" font-family="Georgia, serif" font-size="96" fill="#ECE6DA" fill-opacity="0.85">${title}</text>
  <text x="${W / 2}" y="${H * 0.42 + 70}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="34" letter-spacing="8" fill="#C9A227">360° PLACEHOLDER · REPLACE WITH RENDER</text>
</svg>`;
}

function still(id, title, [sky, mid, glow, floor]) {
  const W = 2400;
  const H = 1350;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="v" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${sky}"/><stop offset="0.55" stop-color="${mid}"/><stop offset="1" stop-color="${floor}"/>
    </linearGradient>
    <radialGradient id="win" cx="0.3" cy="0.42" r="0.45"><stop offset="0" stop-color="${glow}" stop-opacity="0.8"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#v)"/>
  <rect width="${W}" height="${H}" fill="url(#win)"/>
  <rect x="${W * 0.1}" y="${H * 0.16}" width="${W * 0.42}" height="${H * 0.52}" fill="#ffffff" fill-opacity="0.06" stroke="#ffffff" stroke-opacity="0.22" stroke-width="3"/>
  <line x1="${W * 0.31}" y1="${H * 0.16}" x2="${W * 0.31}" y2="${H * 0.68}" stroke="#ffffff" stroke-opacity="0.22" stroke-width="3"/>
  <polygon points="0,${H} ${W * 0.18},${H * 0.72} ${W * 0.82},${H * 0.72} ${W},${H}" fill="#000000" fill-opacity="0.18"/>
  <text x="${W * 0.5}" y="${H * 0.86}" text-anchor="middle" font-family="Georgia, serif" font-size="72" fill="#ECE6DA" fill-opacity="0.85">${title}</text>
  <text x="${W * 0.5}" y="${H * 0.86 + 56}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="26" letter-spacing="7" fill="#C9A227">STILL PLACEHOLDER · REPLACE WITH RENDER</text>
</svg>`;
}

const files = {
  "living-360.svg": equirect("living", "Living &amp; Kitchen", PALETTES.living),
  "terrace-360.svg": equirect("terrace", "Terrace", PALETTES.terrace),
  "primary.svg": still("primary", "Primary Bedroom", PALETTES.primary),
  "bath.svg": still("bath", "Bath", PALETTES.bath),
  "bedroom2.svg": still("bedroom2", "Bedroom 2", PALETTES.bedroom2),
};
for (const [name, svg] of Object.entries(files)) writeFileSync(join(out, name), svg);
console.log(`✓ wrote ${Object.keys(files).length} placeholders → public/renders/placeholder/`);
