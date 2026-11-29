#!/usr/bin/env node
/**
 * Builds a test tower GLB shaped like an UNOPTIMISED Blender export — hundreds of separate
 * meshes, one object per residence named unit_L19_A, real PNG textures (incl. a normal map) —
 * then runs both production optimisers over it:
 *
 *   assets/models/test-tower.raw.glb      (source, never shipped)
 *   public/models/test-tower.glb          Meshopt + KTX2
 *   public/models/test-tower.draco.glb    Draco   + KTX2
 *
 * Proves the whole Draco / Meshopt / KTX2 path end-to-end before the real model exists.
 */
import { mkdirSync, statSync } from "node:fs";
import { Document } from "@gltf-transform/core";
import { KHRMaterialsEmissiveStrength } from "@gltf-transform/extensions";
import sharp from "sharp";
import { createIO, optimize, stats } from "./lib/glb-optimize.mjs";

const HALF = 11, FLOOR_H = 3.4, SLAB_T = 0.34, PODIUM_H = 9, FLOORS = 32;
const LINES = ["A", "B", "C", "D"];
const FACES = { A: [0, 1], B: [1, 0], C: [0, -1], D: [-1, 0] }; // outward normal (x, z)
const depthOf = (f, li) => 1.1 + 1.05 * (0.5 + 0.5 * Math.sin(f * 0.36 + li * 1.25));

// Seeded noise for textures + lit windows.
let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

async function png(size, fn) {
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b] = fn(x / size, y / size);
      const i = (y * size + x) * 4;
      px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
    }
  return new Uint8Array(await sharp(px, { raw: { width: size, height: size, channels: 4 } }).png().toBuffer());
}

const doc = new Document();
const strength = doc.createExtension(KHRMaterialsEmissiveStrength);
const buffer = doc.createBuffer();
const scene = doc.createScene("Scene");

// ── textures (real PNGs, like an artist would export) ────────────────
const concreteTex = doc.createTexture("concrete_basecolor").setMimeType("image/png").setImage(
  await png(1024, (u, v) => {
    const n = 205 + Math.floor((Math.sin(u * 91) * Math.cos(v * 77) + rnd() * 0.6) * 14);
    return [n, n - 4, n - 12];
  }),
);
const concreteNrm = doc.createTexture("concrete_normal").setMimeType("image/png").setImage(
  await png(512, (u, v) => [128 + Math.round(Math.sin(u * 140) * 12), 128 + Math.round(Math.cos(v * 140) * 12), 255]),
);

// ── materials ────────────────────────────────────────────────────────
const M = {
  concrete: doc.createMaterial("Concrete").setBaseColorTexture(concreteTex).setNormalTexture(concreteNrm).setRoughnessFactor(0.85).setMetallicFactor(0),
  glass: doc.createMaterial("Glass").setBaseColorFactor([0.42, 0.56, 0.68, 0.42]).setAlphaMode("BLEND").setRoughnessFactor(0.05).setMetallicFactor(0.9),
  lit: doc
    .createMaterial("Interior_Lit")
    .setBaseColorFactor([0.05, 0.04, 0.03, 1])
    .setEmissiveFactor([1, 0.79, 0.54])
    .setExtension("KHR_materials_emissive_strength", strength.createEmissiveStrength().setEmissiveStrength(2.4)),
  dark: doc.createMaterial("Interior_Dark").setBaseColorFactor([0.08, 0.1, 0.13, 1]).setRoughnessFactor(0.9),
  metal: doc.createMaterial("Bronze").setBaseColorFactor([0.17, 0.155, 0.135, 1]).setRoughnessFactor(0.35).setMetallicFactor(0.9),
  brass: doc.createMaterial("Brass").setBaseColorFactor([0.79, 0.64, 0.15, 1]).setRoughnessFactor(0.3).setMetallicFactor(1),
};

// ── box primitive (24 verts, uv per face) ───────────────────────────
function boxPrim(cx, cy, cz, sx, sy, sz, rotY, material) {
  const faces = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const rot = ([x, y, z]) => [x * c + z * s, y, -x * s + z * c];
  const pos = [], nrm = [], uv = [], idx = [];
  for (const [n, u, v] of faces) {
    const base = pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const local = [0, 1, 2].map((k) => (n[k] + u[k] * a + v[k] * b) * 0.5 * [sx, sy, sz][k]);
      const w = rot(local);
      pos.push(cx + w[0], cy + w[1], cz + w[2]);
      nrm.push(...rot(n));
      // world-scaled UVs so the concrete texture tiles at ~2 m
      uv.push(((a + 1) / 2) * Math.max(sx, sz) * 0.5, ((b + 1) / 2) * sy * 0.5);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const acc = (arr, type, Ctor) => doc.createAccessor().setType(type).setArray(new Ctor(arr)).setBuffer(buffer);
  return doc
    .createPrimitive()
    .setAttribute("POSITION", acc(pos, "VEC3", Float32Array))
    .setAttribute("NORMAL", acc(nrm, "VEC3", Float32Array))
    .setAttribute("TEXCOORD_0", acc(uv, "VEC2", Float32Array))
    .setIndices(acc(idx, "SCALAR", Uint16Array))
    .setMaterial(material);
}
const node = (name, prims) => {
  const mesh = doc.createMesh(name);
  for (const p of prims) mesh.addPrimitive(p);
  const n = doc.createNode(name).setMesh(mesh);
  scene.addChild(n);
  return n;
};

// ── residences: one object per unit, like a Blender export ──────────
for (let f = 1; f <= FLOORS; f++) {
  const base = PODIUM_H + (f - 1) * FLOOR_H;
  LINES.forEach((line, li) => {
    const [nx, nz] = FACES[line];
    const rotY = Math.atan2(nx, nz);
    const d = depthOf(f, li);
    const at = (out) => [nx * out, nz * out];
    const [bx, bz] = at(HALF + d / 2);
    const [gx, gz] = at(HALF - 0.15);
    const [ix, iz] = at(HALF - 3.2);
    const [rx, rz] = at(HALF + d - 0.08);
    const id = `unit_L${String(f).padStart(2, "0")}_${line}`;
    node(id, [
      boxPrim(bx, base + SLAB_T * 0.6, bz, HALF * 2, SLAB_T * 0.8, d, rotY, M.concrete),
      boxPrim(gx, base + SLAB_T + (FLOOR_H - SLAB_T) / 2, gz, HALF * 2 - 0.9, FLOOR_H - SLAB_T, 0.06, rotY, M.glass),
      boxPrim(ix, base + SLAB_T + (FLOOR_H - SLAB_T) / 2, iz, HALF * 2 - 1.2, FLOOR_H - SLAB_T, 0.05, rotY, rnd() < 0.18 ? M.lit : M.dark),
      boxPrim(rx, base + SLAB_T + 1.05, rz, HALF * 2 - 0.2, 0.05, 0.07, rotY, M.metal),
    ]);
  });
}
// ── structure: separate objects (floor plates, columns, podium, crown fins) ──
for (let f = 1; f <= FLOORS + 1; f++) node(`Plate.${String(f).padStart(3, "0")}`, [boxPrim(0, PODIUM_H + (f - 1) * FLOOR_H + SLAB_T / 2, 0, HALF * 2, SLAB_T, HALF * 2, 0, M.concrete)]);
const TOP = PODIUM_H + FLOORS * FLOOR_H;
for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) node(`Column.${sx}${sz}`, [boxPrim(sx * (HALF - 0.4), PODIUM_H + (TOP - PODIUM_H) / 2, sz * (HALF - 0.4), 1.1, TOP - PODIUM_H, 1.1, 0, M.concrete)]);
node("Podium", [boxPrim(0, PODIUM_H - 1.6, 0, 38, 3.2, 38, 0, M.concrete)]);
let fin = 0;
for (const line of LINES) {
  const [nx, nz] = FACES[line];
  for (let k = 0; k < 11; k++) {
    const t = -HALF + 0.6 + (k / 10) * (HALF * 2 - 1.2);
    const h = 11 * (0.55 + 0.45 * Math.cos((k / 10) * 2 - 1));
    const tx = nz !== 0 ? t * nz : 0, tz = nx !== 0 ? -t * nx : 0;
    node(`CrownFin.${String(fin++).padStart(3, "0")}`, [boxPrim(nx * (HALF + 0.3) + tx, TOP + SLAB_T + h / 2, nz * (HALF + 0.3) + tz, 0.22, h, 0.9, Math.atan2(nx, nz), M.brass)]);
  }
}

// ── write raw + optimised variants ──────────────────────────────────
mkdirSync("assets/models", { recursive: true });
mkdirSync("public/models", { recursive: true });
const io = await createIO();
const raw = "assets/models/test-tower.raw.glb";
await io.write(raw, doc);
const rawStats = { bytes: statSync(raw).size, ...stats(doc) };

const mb = (b) => `${(b / 1048576).toFixed(3)} MB`;
const rows = { raw: { ...rawStats, bytes: mb(rawStats.bytes) } };
for (const [geometry, out] of [["meshopt", "public/models/test-tower.glb"], ["draco", "public/models/test-tower.draco.glb"]]) {
  const d = await io.read(raw);
  const t0 = performance.now();
  await optimize(d, { geometry, ktx2: true, maxTexture: 1024 });
  await io.write(out, d);
  rows[`${geometry}+ktx2`] = { bytes: mb(statSync(out).size), ...stats(d), ms: Math.round(performance.now() - t0) };
}
console.table(rows);
