/**
 * Shared GLB optimisation (glTF-Transform). Used by optimize-glb.mjs and make-test-tower-glb.mjs.
 *
 *   dedup → instance → prune → weld → resize textures → KTX2 (Basis) → Meshopt | Draco
 *
 * KTX2 is encoded with ktx2-encoder (Basis Universal compiled to WASM) and decoded inputs via
 * sharp — no `toktx` binary needed. Colour slots → ETC1S + sRGB (small); normal / data slots →
 * UASTC + linear (quality). Mipmaps are always generated: the app's low tier drops mip 0.
 */
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, draco, instance, meshopt, prune, textureCompress, weld } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import { ktx2 } from "ktx2-encoder/gltf-transform";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

export async function createIO() {
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  return new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      "draco3d.decoder": await draco3d.createDecoderModule(),
      "draco3d.encoder": await draco3d.createEncoderModule(),
      "meshopt.decoder": MeshoptDecoder,
      "meshopt.encoder": MeshoptEncoder,
    });
}

const imageDecoder = async (buffer) => {
  const { data, info } = await sharp(Buffer.from(buffer)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
};

export function stats(doc) {
  const root = doc.getRoot();
  const prims = root.listMeshes().reduce((n, m) => n + m.listPrimitives().length, 0);
  return {
    nodes: root.listNodes().length,
    meshes: root.listMeshes().length,
    primitives: prims,
    materials: root.listMaterials().length,
    textures: root.listTextures().length,
    textureTypes: [...new Set(root.listTextures().map((t) => t.getMimeType()))].join(","),
  };
}

/**
 * @param {import("@gltf-transform/core").Document} doc
 * @param {{ geometry?: "meshopt"|"draco"|"none", ktx2?: boolean, maxTexture?: number }} opts
 */
export async function optimize(doc, { geometry = "meshopt", ktx2: useKtx2 = true, maxTexture = 2048 } = {}) {
  await doc.transform(
    dedup(),
    // Repeated meshes (fins, mullions…) become EXT_mesh_gpu_instancing — smaller file; the app
    // expands and merges them per material at load anyway.
    instance({ min: 5 }),
    prune(),
    weld(),
  );
  if (doc.getRoot().listTextures().length) {
    await doc.transform(textureCompress({ encoder: sharp, resize: [maxTexture, maxTexture], targetFormat: "png" }));
    if (useKtx2) {
      const common = { isKTX2File: true, generateMipmap: true, imageDecoder };
      await doc.transform(
        ktx2({ ...common, slots: /^(baseColor|emissive)/, isUASTC: false, qualityLevel: 160, compressionLevel: 2, isPerceptual: true, isSetKTX2SRGBTransferFunc: true }),
        ktx2({ ...common, slots: /^normal/, isUASTC: true, isNormalMap: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true }),
        ktx2({ ...common, slots: /^(metallicRoughness|occlusion)/, isUASTC: true, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, needSupercompression: true }),
      );
    }
  }
  if (geometry === "draco") await doc.transform(draco({ method: "edgebreaker" }));
  else if (geometry === "meshopt") await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  return doc;
}
