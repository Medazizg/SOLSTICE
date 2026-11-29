/**
 * GLB loading: GLTFLoader + Draco (geometry) + Meshopt (geometry/animation) + KTX2 (textures).
 * Decoders are self-hosted from the installed three (scripts/copy-decoders.mjs), never a CDN.
 * Uses THREE.DefaultLoadingManager on purpose: drei's useProgress → the boot loader waits for it.
 */
import * as THREE from "three";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { type GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

let draco: DRACOLoader | null = null;
let ktx2: KTX2Loader | null = null;
let gltf: GLTFLoader | null = null;

export function getGLTFLoader(gl: THREE.WebGLRenderer): GLTFLoader {
  if (gltf) return gltf;
  draco = new DRACOLoader(THREE.DefaultLoadingManager).setDecoderPath("/decoders/draco/").setDecoderConfig({ type: "wasm" });
  // detectSupport picks the best GPU format this device supports (ASTC / BC7 / ETC2 / …).
  ktx2 = new KTX2Loader(THREE.DefaultLoadingManager).setTranscoderPath("/decoders/basis/").detectSupport(gl);
  gltf = new GLTFLoader(THREE.DefaultLoadingManager).setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  return gltf;
}

export function loadGLTF(url: string, gl: THREE.WebGLRenderer): Promise<GLTF> {
  return getGLTFLoader(gl).loadAsync(url);
}

export function disposeLoaders(): void {
  draco?.dispose();
  ktx2?.dispose();
  draco = ktx2 = null;
  gltf = null;
}
