#!/usr/bin/env node
/**
 * Compress every source GLB for the web, twice:
 *
 *     npm run glb:compress                       assets/models/*.glb → public/models/
 *     npm run glb:compress -- path/a.glb …       just those files
 *
 *   <name>.glb      2048 px textures   (HIGH tier)
 *   <name>.1k.glb   1024 px textures   (LOW + MEDIUM, see src/lib/towerSource.ts)
 *
 * Each pass is exactly:
 *   gltf-transform optimize in.glb out.glb --compress meshopt --texture-compress ktx2 --texture-size <N> --simplify
 *
 * The CLI's KTX2 step needs KTX-Software (`ktx` / `toktx` on PATH: https://github.com/KhronosGroup/KTX-Software/releases).
 * Without it the script runs the same command with `--texture-compress false` and then encodes
 * KTX2 with the in-repo Basis encoder (WASM, scripts/lib/glb-optimize.mjs: ETC1S for colour,
 * UASTC for normal / data maps, mipmapped). Same result, no native install.
 * Source names ending in `.raw.glb` drop the `.raw`. Any output over 4 MB fails the build.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { prune } from "@gltf-transform/functions";
import { ktx2 } from "ktx2-encoder/gltf-transform";
import sharp from "sharp";
import { createIO } from "./lib/glb-optimize.mjs";

const root = process.cwd();
const outDir = join(root, "public", "models");
const args = process.argv.slice(2);
const inputs = args.length
  ? args
  : existsSync(join(root, "assets", "models"))
    ? readdirSync(join(root, "assets", "models"))
        .filter((f) => f.toLowerCase().endsWith(".glb"))
        .map((f) => join(root, "assets", "models", f))
    : [];
if (!inputs.length) {
  console.error("No GLBs found. Put Blender exports in assets/models/ or pass paths.");
  process.exit(1);
}

const hasKtxCli = ["ktx", "toktx"].some((bin) => spawnSync(bin, ["--version"], { stdio: "ignore", shell: process.platform === "win32" }).status === 0);
const cli = join(root, "node_modules", ".bin", process.platform === "win32" ? "gltf-transform.cmd" : "gltf-transform");
if (!hasKtxCli) console.warn("⚠ KTX-Software not found: CLI pass without texture compression, then KTX2 via the WASM Basis encoder.\n");

const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(Buffer.from(buffer)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
};

async function encodeKtx2(file) {
  const io = await createIO();
  const doc = await io.read(file);
  if (!doc.getRoot().listTextures().length) return;
  const common = { isKTX2File: true, generateMipmap: true, imageDecoder };
  await doc.transform(
    ktx2({ ...common, slots: /^(baseColor|emissive)/, isUASTC: false, qualityLevel: 160, compressionLevel: 2, isPerceptual: true, isSetKTX2SRGBTransferFunc: true }),
    ktx2({ ...common, slots: /^normal/, isUASTC: true, isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true }),
    ktx2({ ...common, slots: /^(metallicRoughness|occlusion)/, isUASTC: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true }),
    prune(),
  );
  await io.write(file, doc); // EXT_meshopt_compression from the CLI pass is kept on write
}

const mb = (b) => `${(b / 1048576).toFixed(2)} MB`;
mkdirSync(outDir, { recursive: true });
let failed = false;
for (const input of inputs) {
  const name = basename(input).replace(/(\.raw)?\.glb$/i, "");
  for (const [size, suffix] of [
    [2048, ""],
    [1024, ".1k"],
  ]) {
    const out = join(outDir, `${name}${suffix}.glb`);
    const flags = ["optimize", input, out, "--compress", "meshopt", "--texture-compress", hasKtxCli ? "ktx2" : "false", "--texture-size", String(size), "--simplify", "true"];
    console.log(`$ gltf-transform ${flags.join(" ")}`);
    execFileSync(cli, flags, { stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32" });
    if (!hasKtxCli) await encodeKtx2(out);
    const bytes = statSync(out).size;
    console.log(`  → ${out.replace(root, ".")}  ${mb(statSync(input).size)} → ${mb(bytes)}\n`);
    if (bytes > 4 * 1048576) failed = true;
  }
}
if (failed) {
  console.error("✕ an output is over the 4 MB GLB budget: the build will fail.");
  process.exit(1);
}
