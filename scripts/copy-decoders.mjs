#!/usr/bin/env node
/**
 * Self-host the GLB decoders from the INSTALLED three (so they always match its loaders):
 *   public/decoders/draco/  draco_decoder.wasm + draco_wasm_wrapper.js   (Draco geometry)
 *   public/decoders/basis/  basis_transcoder.js + basis_transcoder.wasm  (KTX2 / Basis textures)
 * Meshopt needs no files — its decoder is an ES module bundled with the app chunk that uses it.
 * Runs on postinstall + prebuild. Decoders are fetched only when a GLB is actually loaded.
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const libs = join(process.cwd(), "node_modules", "three", "examples", "jsm", "libs");
const out = join(process.cwd(), "public", "decoders");
const files = [
  ["draco/gltf/draco_decoder.wasm", "draco/draco_decoder.wasm"],
  ["draco/gltf/draco_wasm_wrapper.js", "draco/draco_wasm_wrapper.js"],
  ["basis/basis_transcoder.js", "basis/basis_transcoder.js"],
  ["basis/basis_transcoder.wasm", "basis/basis_transcoder.wasm"],
];
for (const [from, to] of files) {
  mkdirSync(join(out, to, ".."), { recursive: true });
  copyFileSync(join(libs, from), join(out, to));
}
console.log(`✓ decoders → public/decoders (${files.length} files)`);
