/**
 * Half-resolution textures for the low tier — applied BEFORE first GPU upload.
 *
 *  · compressed (KTX2 / Basis): drop mip 0 → the texture becomes its own ½-res mip chain.
 *    No re-encode, no CPU pixels touched, and VRAM drops to ~¼.
 *  · image-backed (JPG/PNG/WebP/SVG, incl. plain-image GLB textures): re-decode at ½ size with
 *    createImageBitmap(resize*) — scaled off the main thread. Canvas downscale as a fallback.
 */
import * as THREE from "three";

type Sized = { width: number; height: number };

export async function halveTexture<T extends THREE.Texture>(tex: T): Promise<T> {
  if ((tex as unknown as THREE.CompressedTexture).isCompressedTexture) {
    const ct = tex as unknown as THREE.CompressedTexture;
    const mips = ct.mipmaps as unknown as Array<Sized & { data: ArrayBufferView }>;
    if (mips && mips.length > 1) {
      ct.mipmaps = mips.slice(1) as unknown as THREE.CompressedTexture["mipmaps"];
      const top = mips[1]!;
      (ct.image as Sized).width = top.width;
      (ct.image as Sized).height = top.height;
      ct.needsUpdate = true;
    }
    return tex;
  }

  const img = tex.image as (CanvasImageSource & Sized) | null | undefined;
  if (!img || !img.width || !img.height || img.width < 64) return tex;
  const w = Math.max(1, Math.floor(img.width / 2));
  const h = Math.max(1, Math.floor(img.height / 2));
  try {
    // ImageBitmap uploads ignore UNPACK_FLIP_Y, so the flip is baked here and flipY turned off.
    const bmp = await createImageBitmap(img, {
      resizeWidth: w,
      resizeHeight: h,
      resizeQuality: "high",
      imageOrientation: tex.flipY ? "flipY" : "from-image",
      premultiplyAlpha: "none",
    });
    tex.image = bmp;
    tex.flipY = false;
  } catch {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")?.drawImage(img, 0, 0, w, h);
    tex.image = c;
  }
  tex.needsUpdate = true;
  return tex;
}

/** Halve every texture referenced by the materials under `root` (each texture once). */
export async function halveTexturesIn(root: THREE.Object3D): Promise<number> {
  const seen = new Set<THREE.Texture>();
  root.traverse((o) => {
    const mats = (o as THREE.Mesh).material;
    if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats]) {
      for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) seen.add(v as THREE.Texture);
    }
  });
  await Promise.all([...seen].map((t) => halveTexture(t)));
  return seen.size;
}
