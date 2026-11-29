/**
 * Baked lighting — "fake the light, don't compute it".
 *
 *   USE_BAKED = false  real-time preview: PBR textures, shadow map, contact-AO decals
 *   USE_BAKED = true   static meshes draw a Blender-baked Combined texture through
 *                      <BakedMaterial> (MeshBasicMaterial: no lights, no runtime shading)
 *
 * Flip DEFAULT_USE_BAKED, or set NEXT_PUBLIC_USE_BAKED=1 at build time, or add ?baked=1 / ?baked=0
 * to the URL (QA). A scene that has no bake registered yet always falls back to real-time.
 * The bake pipeline itself is documented in README.md → "Baked lighting".
 */
import * as THREE from "three";
import { type Line, parseUnitId } from "@/data/units";

const DEFAULT_USE_BAKED = false;

function resolve(): boolean {
  if (typeof window !== "undefined") {
    const q = new URLSearchParams(window.location.search).get("baked");
    if (q === "1") return true;
    if (q === "0") return false;
  }
  const env = process.env.NEXT_PUBLIC_USE_BAKED;
  if (env === "1") return true;
  if (env === "0") return false;
  return DEFAULT_USE_BAKED;
}

export const USE_BAKED: boolean = resolve();

/** A baked plan: the GLB (baked texture embedded on UVMap_Bake) + the unit it was exported from. */
export interface BakedPlanAsset {
  glb: string;
  /** The dollhouse layout depends on the unit (depth from SF, terrace from floor) — hit areas and
   * the cutaway use this unit's layout so they line up with the baked geometry. */
  unitId: string;
}

/**
 * One bake per apartment line (plan depth comes from the line's area). Register a bake here once
 * its GLB is in public/models/baked/, e.g.
 *   A: { glb: "/models/baked/plan_A.glb", unitId: "unit_L19_A" },
 */
export const BAKED_PLANS: Partial<Record<Line, BakedPlanAsset>> = {};

export function bakedPlanFor(unitId: string | null | undefined): BakedPlanAsset | null {
  if (!USE_BAKED || !unitId) return null;
  const u = parseUnitId(unitId);
  return (u && BAKED_PLANS[u.line]) || null;
}

// ── baked materials (unlit) ────────────────────────────────────────────

/** Blender "UVMap_Bake" → glTF TEXCOORD_1 → three `uv1`. */
export const BAKE_UV_CHANNEL = 1;

/** sRGB colour data, glTF orientation (no flip), second UV channel. Idempotent. */
export function prepareBakedTexture(tex: THREE.Texture, channel = BAKE_UV_CHANNEL): THREE.Texture {
  if (tex.colorSpace !== THREE.SRGBColorSpace || tex.channel !== channel || tex.flipY) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.channel = channel;
    tex.flipY = false;
    tex.needsUpdate = true;
  }
  return tex;
}

/** The imperative twin of <BakedMaterial>: MeshBasicMaterial (no lights) with the bake as `map`. */
export function makeBakedMaterial(map: THREE.Texture, name = "baked"): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ name, map: prepareBakedTexture(map, Math.max(map.channel, BAKE_UV_CHANNEL)) });
}

/**
 * Swap for loaded GLBs: a material whose base-colour texture sits on UV channel >= 1 (the export
 * contract in README.md) becomes a baked material. Anything else returns null (keep it).
 */
export function toBakedMaterial(material: THREE.Material): THREE.MeshBasicMaterial | null {
  const map = (material as THREE.MeshStandardMaterial).map;
  if (!map || map.channel < 1) return null;
  return makeBakedMaterial(map, `baked_${material.name || material.uuid.slice(0, 8)}`);
}
