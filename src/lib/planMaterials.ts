/**
 * Plan dollhouse surfaces — real-time path.
 *
 *  · BEVEL: one RoundedBoxGeometry shared by every instance, re-shaped in the vertex shader so the
 *    chamfer is the SAME size in metres on every box, whatever its (non-uniform) instance scale.
 *    Each vertex is stored as corner sign + unit offset; the shader rebuilds
 *    `corner · (size/2 − r) + offset · r` per instance. r comes from the instance (3 mm joinery,
 *    35 mm upholstery) and is clamped to the box's thinnest side.
 *  · BOX-MAPPED PBR: UVs are generated from plan-space metres on the face's axis, so textures have
 *    real-world scale (`tile` = metres per repeat) and stay continuous across neighbouring boxes.
 *    Normal maps use three's derivative tangent frame, so no tangents are needed.
 *  · PER-INSTANCE SURFACE (aSurf): emissive lift · roughness multiplier · edge radius · grunge.
 *  · IMPERFECTION: a large-scale tileable fBm (≈11 m period, never visibly repeats in a 21 m plan)
 *    drifts roughness and adds faint dirt on surfaces with grunge > 0 (floors, worktops).
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Surface } from "./plan";

export interface SurfaceDef {
  /** Metres covered by one texture repeat (Poly Haven's published real-world size). */
  tile: number;
  /**
   * "true" = sRGB albedo map; "detail" = linear luminance (mean 0.5) × instance tint × 2;
   * "plank" = the generated plank CanvasTexture (makePlankTexture); null = no map.
   */
  albedo: "true" | "detail" | "plank" | null;
  /** Load `<surface>_normal.webp`. */
  normal: boolean;
  /** Load the ARM (AO / roughness / metalness) map. Off = roughness is exactly the instance value. */
  arm: boolean;
  metalness: number;
  normalScale: number;
  aoIntensity: number;
  /** Base colour (only for map-less surfaces). */
  color?: string;
  anisotropy: number;
}

/**
 * High-key scale-model look: every surface is a painted, matte finish (MDF / plaster). The floor
 * is a generated plank texture (18 cm planks, real-world repeat, see makePlankTexture), and no
 * surface uses an ARM map: the roughness is exactly the per-instance value, and there is no
 * texture AO to mottle the near-white paint. Normal maps stay, softened, for a touch of relief.
 */
export const SURFACE_DEF: Record<Surface, SurfaceDef> = {
  oak: { tile: 3.6 /* = PLANK_TILE */, albedo: "plank", normal: false, arm: false, metalness: 0, normalScale: 0, aoIntensity: 0, anisotropy: 8 },
  travertine: { tile: 1.5, albedo: null, normal: true, arm: false, metalness: 0, normalScale: 0.25, aoIntensity: 0, anisotropy: 4 },
  wood: { tile: 1.83, albedo: null, normal: true, arm: false, metalness: 0, normalScale: 0.15, aoIntensity: 0, anisotropy: 2 },
  linen: { tile: 0.27, albedo: null, normal: true, arm: false, metalness: 0, normalScale: 0.4, aoIntensity: 0, anisotropy: 4 },
  plaster: { tile: 3.2, albedo: null, normal: true, arm: false, metalness: 0, normalScale: 0.2, aoIntensity: 0, anisotropy: 2 },
  // Metal accents: the one surface allowed a sheen.
  brass: { tile: 0.6, albedo: null, normal: true, arm: false, metalness: 0.6, normalScale: 0.2, aoIntensity: 0, color: "#C7B49A", anisotropy: 4 },
};

/** Metres covered by one repeat of the plank texture: 20 planks of 18 cm across. */
export const PLANK_TILE = 3.6;

/**
 * Floor planks as a CanvasTexture: 18 cm planks running along the texture's V axis, staggered
 * butt joints, 1 px seams #B99A74, per-plank tone between #C7A47E and #D7B894 plus faint
 * lengthwise grain. One repeat = PLANK_TILE metres (correct real-world scale). The shader's
 * top-face UVs are plan (x, z), so planks run along z; `aUvRot` turns them for rooms whose long
 * axis is x.
 */
export function makePlankTexture(anisotropy = 8, size = 1024): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  let seed = 0x51a7e;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const lo = new THREE.Color("#C7A47E");
  const hi = new THREE.Color("#D7B894");
  const tmp = new THREE.Color();
  const pxPerM = size / PLANK_TILE;
  const cols = Math.round(PLANK_TILE / 0.18);
  const colW = size / cols;
  const seam = "#B99A74";
  for (let col = 0; col < cols; col++) {
    const x0 = Math.round(col * colW);
    const x1 = Math.round((col + 1) * colW);
    let y = -rnd() * 2.2 * pxPerM; // staggered start; wraps so the tile repeats seamlessly
    while (y < size) {
      const len = (0.9 + rnd() * 1.5) * pxPerM;
      tmp.copy(lo).lerp(hi, 0.15 + rnd() * 0.85);
      ctx.fillStyle = `#${tmp.getHexString()}`;
      const drawSpan = (ya: number, yb: number) => {
        const a = Math.max(0, ya);
        const b = Math.min(size, yb);
        if (b > a) ctx.fillRect(x0, a, x1 - x0, b - a);
      };
      drawSpan(y, y + len);
      if (y < 0) drawSpan(y + size, y + len + size);
      // faint lengthwise grain
      ctx.globalAlpha = 0.06;
      for (let g = 0; g < 4; g++) {
        const gx = x0 + 3 + rnd() * (x1 - x0 - 6);
        ctx.fillStyle = rnd() > 0.5 ? "#9c7d58" : "#e6cfae";
        ctx.fillRect(gx, Math.max(0, y), 1, Math.min(len, size - Math.max(0, y)));
      }
      ctx.globalAlpha = 1;
      // butt joint
      ctx.fillStyle = seam;
      const yj = Math.round(y + len) % size;
      ctx.fillRect(x0, (yj + size) % size, x1 - x0, 1);
      y += len;
    }
    ctx.fillStyle = seam;
    ctx.fillRect(x0, 0, 1, size); // long seam
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

const TEX_DIR = "/textures/plan";
export type SurfaceTextureKey = `${Surface}_${"albedo" | "normal" | "arm"}` | "grunge";

/** Every texture URL the plan needs (drei useTexture suspends on it under the boot loader). */
export function surfaceTextureUrls(): Record<SurfaceTextureKey, string> {
  const out: Partial<Record<SurfaceTextureKey, string>> = { grunge: `${TEX_DIR}/grunge.webp` };
  for (const [s, def] of Object.entries(SURFACE_DEF) as [Surface, SurfaceDef][]) {
    if (def.albedo === "true" || def.albedo === "detail") out[`${s}_albedo`] = `${TEX_DIR}/${s}_albedo.webp`;
    if (def.normal) out[`${s}_normal`] = `${TEX_DIR}/${s}_normal.webp`;
    if (def.arm) out[`${s}_arm`] = `${TEX_DIR}/${s}_arm.webp`;
  }
  return out as Record<SurfaceTextureKey, string>;
}

/** Colour space, wrapping, filtering. Only a true albedo is colour data; everything else is linear. */
export function configureSurfaceTextures(tex: Record<string, THREE.Texture>, gl: THREE.WebGLRenderer): void {
  const maxAniso = gl.capabilities.getMaxAnisotropy();
  for (const [key, t] of Object.entries(tex)) {
    const surface = key.split("_")[0] as Surface;
    const def = SURFACE_DEF[surface];
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = key.endsWith("_albedo") && def?.albedo === "true" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = Math.min(def?.anisotropy ?? 1, maxAniso);
    t.needsUpdate = true;
  }
}

// ── geometry ──────────────────────────────────────────────────────────

const BASE_RADIUS = 0.1; // only defines the shape's topology; the real radius is per instance

/**
 * Unit rounded box carrying `aCorner` (xyz = corner sign, w = face axis 0|1|2) and `aRound`
 * (unit offset from the inner corner = the smooth normal).
 */
export function makeBevelBoxGeometry(): THREE.BufferGeometry {
  const src = new RoundedBoxGeometry(1, 1, 1, 2, BASE_RADIUS);
  const pos = src.getAttribute("position") as THREE.BufferAttribute;
  const nrm = src.getAttribute("normal") as THREE.BufferAttribute;
  const n = pos.count;
  const perFace = n / 6; // BoxGeometry order: +x −x +y −y +z −z
  const corner = new Float32Array(n * 4);
  const sharp = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) {
      const s = Math.sign(pos.getComponent(i, a)) || 1;
      corner[i * 4 + a] = s;
      sharp[i * 3 + a] = s * 0.5;
    }
    corner[i * 4 + 3] = Math.floor(Math.floor(i / perFace) / 2);
  }
  const g = new THREE.BufferGeometry();
  // `position` is the SHARP unit box: the surface shader never reads it (it rebuilds the bevel from
  // aCorner/aRound), but the default depth material does — so shadows stay true-size boxes instead
  // of inheriting the template's 0.1 radius stretched by the instance scale.
  g.setAttribute("position", new THREE.BufferAttribute(sharp, 3));
  g.setAttribute("normal", nrm);
  g.setAttribute("uv", src.getAttribute("uv"));
  g.setAttribute("aCorner", new THREE.BufferAttribute(corner, 4));
  g.setAttribute("aRound", nrm);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.sqrt(3) / 2);
  return g;
}

/** A per-mesh view of the shared geometry: same vertex buffers, own instanced `aSurf` + `aUvRot`. */
export function instanceGeometry(
  base: THREE.BufferGeometry,
  max: number,
): { geometry: THREE.BufferGeometry; surf: THREE.InstancedBufferAttribute; uvRot: THREE.InstancedBufferAttribute } {
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(base.attributes)) g.setAttribute(name, attr);
  g.boundingSphere = base.boundingSphere;
  const surf = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  surf.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute("aSurf", surf);
  // 1 = turn the top-face UVs 90° (floor planks along the room's long axis).
  const uvRot = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
  g.setAttribute("aUvRot", uvRot);
  return { geometry: g, surf, uvRot };
}

// ── shader patch ──────────────────────────────────────────────────────

const VERT_DECL = /* glsl */ `
attribute vec4 aCorner;
attribute vec3 aRound;
attribute vec4 aSurf; // x lift · y rough · z radius · w grunge
attribute float aUvRot;
varying float vLift;
varying float vRough;
varying float vGrunge;
varying vec2 vBoxUv;
uniform float uTile;
`;

/** Replaces beginnormal: bevel rebuild, box-mapped UVs, per-instance surface varyings. */
const VERT_BEVEL = /* glsl */ `
vec3 bvS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
float bvR = min(aSurf.z, 0.5 * min(bvS.x, min(bvS.y, bvS.z)));
vec3 bvLocal = aCorner.xyz * (0.5 * bvS - bvR) + aRound * bvR;      // metres, instance-centred
vec3 bvPlan = bvLocal + instanceMatrix[3].xyz;                       // metres, plan space (no rotation)
vBoxUv = aCorner.w < 0.5 ? bvPlan.zy : (aCorner.w < 1.5 ? bvPlan.xz : bvPlan.xy);
if (aUvRot > 0.5 && aCorner.w > 0.5 && aCorner.w < 1.5) vBoxUv = vBoxUv.yx;
vLift = aSurf.x;
vRough = aSurf.y;
vGrunge = aSurf.w;
vec2 bvUv = vBoxUv / uTile;
#ifdef USE_MAP
  vMapUv = bvUv;
#endif
#ifdef USE_NORMALMAP
  vNormalMapUv = bvUv;
#endif
#ifdef USE_ROUGHNESSMAP
  vRoughnessMapUv = bvUv;
#endif
#ifdef USE_METALNESSMAP
  vMetalnessMapUv = bvUv;
#endif
#ifdef USE_AOMAP
  vAoMapUv = bvUv;
#endif
// three's instancing normal transform divides by scale² and multiplies by the matrix → scale·aRound
// lands exactly on aRound (the true normal of the re-shaped, metric bevel).
vec3 objectNormal = aRound * bvS;
#ifdef USE_TANGENT
  vec3 objectTangent = vec3( tangent.xyz );
#endif
`;

const VERT_POSITION = /* glsl */ `
vec3 transformed = bvLocal / max(bvS, vec3(1e-5));
`;

const FRAG_DECL = /* glsl */ `
varying float vLift;
varying float vRough;
varying float vGrunge;
varying vec2 vBoxUv;
uniform sampler2D uGrunge;
`;

const FRAG_COLOR = /* glsl */ `
vec3 grBroad = texture2D(uGrunge, vBoxUv * 0.09).rgb;          // ~11 m period
vec3 grFine = texture2D(uGrunge, vBoxUv * 0.41 + 0.37).rgb;    // ~2.4 m period, offset
float grDirt = grFine.g * vGrunge;
diffuseColor.rgb *= 1.0 - 0.09 * grDirt - 0.06 * vGrunge * (grBroad.r - 0.5);
`;

const FRAG_ROUGH = /* glsl */ `
roughnessFactor *= vRough;
// Large-scale drift: polished traffic paths vs dull corners, scuffs read slightly rougher.
roughnessFactor *= mix(1.0, 0.78 + 0.44 * grBroad.r + 0.18 * grDirt, vGrunge);
roughnessFactor = clamp(roughnessFactor, 0.04, 1.0);
`;

export interface PatchOptions {
  textured: boolean;
  tile?: number;
  grunge?: THREE.Texture;
}

/** Bevel (+ box-mapped PBR, grunge, per-instance roughness/lift when textured) on an instanced material. */
export function patchPlanSurface<T extends THREE.MeshStandardMaterial>(m: T, opts: PatchOptions): T {
  const tile = { value: opts.tile ?? 1 };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTile = tile;
    if (opts.textured) shader.uniforms.uGrunge = { value: opts.grunge ?? null };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_DECL}`)
      .replace("#include <beginnormal_vertex>", VERT_BEVEL)
      .replace("#include <begin_vertex>", VERT_POSITION);
    let frag = shader.fragmentShader.replace("#include <common>", `#include <common>\n${FRAG_DECL}`);
    if (opts.textured) {
      frag = frag
        .replace("#include <color_fragment>", `#include <color_fragment>\n${FRAG_COLOR}`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${FRAG_ROUGH}`)
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vLift;",
        );
    }
    shader.fragmentShader = frag;
  };
  m.customProgramCacheKey = () => `plan-surface-${opts.textured ? 1 : 0}`;
  return m;
}

/** One MeshStandardMaterial per surface, wired to its texture set. */
export function makeSurfaceMaterial(surface: Surface, tex: Record<string, THREE.Texture>, maxAnisotropy = 8): THREE.MeshStandardMaterial {
  const def = SURFACE_DEF[surface];
  const arm = def.arm ? (tex[`${surface}_arm`] ?? null) : null;
  const m = new THREE.MeshStandardMaterial({
    name: `plan_${surface}`,
    roughness: 1, // × arm.G (if any) × per-instance multiplier × grunge drift
    metalness: def.metalness,
    roughnessMap: arm,
    aoMap: arm && def.aoIntensity > 0 ? arm : null,
    aoMapIntensity: def.aoIntensity,
    metalnessMap: arm && def.metalness > 0 ? arm : null,
    normalMap: tex[`${surface}_normal`] ?? null,
    normalScale: new THREE.Vector2(def.normalScale, def.normalScale),
  });
  if (def.albedo === "plank") m.map = makePlankTexture(Math.min(def.anisotropy, maxAnisotropy));
  else if (def.albedo) m.map = tex[`${surface}_albedo`] ?? null;
  // Detail albedo is mean-0.5 luminance: ×2 brings the instance tint back to its own value.
  if (def.albedo === "detail") m.color.setScalar(2);
  else if (def.color) m.color.set(def.color);
  return patchPlanSurface(m, { textured: true, tile: def.tile, grunge: tex.grunge });
}

// ── contact ambient occlusion ─────────────────────────────────────────

/**
 * Soft dark gradient under every object that meets the floor (and both sides of every wall foot).
 * One instanced quad per contact; `aFoot` = (half footprint x, half footprint z, falloff, strength).
 * The quad is the footprint grown by the falloff; the fragment is a rounded-box SDF with a
 * quadratic falloff — the "cheap soft gradient decal" stand-in for baked AO.
 */
export function makeContactMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "plan_contact_ao",
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    toneMapped: false,
    // Warm taupe, never black or grey: occlusion that sits naturally on the ivory stage.
    uniforms: { uColor: { value: new THREE.Color("#9C8A78") } },
    vertexShader: /* glsl */ `
      attribute vec4 aFoot;
      varying vec2 vP;
      varying vec4 vFoot;
      void main() {
        vFoot = aFoot;
        vP = position.xy * 2.0 * (aFoot.xy + aFoot.z);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vP;
      varying vec4 vFoot;
      void main() {
        vec2 q = abs(vP) - vFoot.xy;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        float t = clamp(d / vFoot.z, 0.0, 1.0);
        float ao = (1.0 - t) * (1.0 - t);
        gl_FragColor = vec4(uColor, ao * vFoot.w);
      }`,
  });
}
