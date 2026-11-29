#!/usr/bin/env node
/**
 * Optimise a Blender export for the experience.
 *
 *   npm run glb:optimize -- assets/models/tower.glb public/models/tower.glb [--geometry=meshopt|draco|none] [--no-ktx2] [--max-texture=2048]
 *
 * Then set NEXT_PUBLIC_TOWER_GLB=/models/tower.glb (or try it live: /?debug&towerglb=/models/tower.glb).
 * The build fails if any public GLB exceeds 4 MB (scripts/check-budget.mjs).
 *
 * Blender export checklist: glTF Binary, +Y up, Apply Modifiers, metres, tower base at the origin,
 * one object (or parent empty) per residence named unit_L{floor:2}_{A|B|C|D}.
 */
import { statSync } from "node:fs";
import { createIO, optimize, stats } from "./lib/glb-optimize.mjs";

const [input, output, ...flags] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: optimize-glb <in.glb> <out.glb> [--geometry=meshopt|draco|none] [--no-ktx2] [--max-texture=2048]");
  process.exit(1);
}
const flag = (k, d) => flags.find((f) => f.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const geometry = flag("geometry", "meshopt");
const maxTexture = Number(flag("max-texture", 2048));
const useKtx2 = !flags.includes("--no-ktx2");

const io = await createIO();
const t0 = performance.now();
const doc = await io.read(input);
const before = { bytes: statSync(input).size, ...stats(doc) };
await optimize(doc, { geometry, ktx2: useKtx2, maxTexture });
await io.write(output, doc);
const after = { bytes: statSync(output).size, ...stats(doc) };
const mb = (b) => `${(b / 1048576).toFixed(2)} MB`;
console.log(`\n${input} → ${output}  (${geometry}${useKtx2 ? " + KTX2" : ""}, ${((performance.now() - t0) / 1000).toFixed(1)}s)`);
console.table({ before: { ...before, bytes: mb(before.bytes) }, after: { ...after, bytes: mb(after.bytes) } });
if (after.bytes > 4 * 1048576) console.warn("⚠ over the 4 MB hero-GLB budget — the build will fail.");
