/**
 * X-ray material patch. Every tower material shares these uniforms, so ONE damped value
 * (uXray) fades ~1,800 instances across 10 draw calls with zero per-object work on the CPU.
 *
 * Per-instance attribute `aUnit = (floor, lineIdx)` identifies which unit an instance
 * belongs to (lineIdx = -1 for floor-wide parts, floor = -10 for structure that never
 * belongs to a unit). Selection is two slots (A → B) blended by uSelMix so switching
 * units cross-fades instead of popping.
 */
import * as THREE from "three";

export const xrayUniforms = {
  uXray: { value: 0 }, // 0 = solid tower, 1 = full x-ray
  uGhost: { value: 0.12 }, // opacity of non-selected geometry at full x-ray
  uSelA: { value: new THREE.Vector2(-100, -100) },
  uSelB: { value: new THREE.Vector2(-100, -100) },
  uSelMix: { value: 1 }, // 0 = slot A selected, 1 = slot B selected
  uGlow: { value: new THREE.Color("#FFC98A").multiplyScalar(1.25) },
  // Ghosts cool toward the glass tone: the warm selected unit pops against a blueprint tower.
  uGhostColor: { value: new THREE.Color("#7FA8C9").multiplyScalar(0.45) },
};

interface PatchOptions {
  /** Floor-wide slabs also stay solid for the floor above (the unit's ceiling). */
  ceiling?: boolean;
  /** Selected unit's interior warms up to the window glow colour. */
  glow?: boolean;
}

const VERT_DECL = /* glsl */ `
attribute vec2 aUnit;
uniform float uXray;
uniform float uGhost;
uniform vec2 uSelA;
uniform vec2 uSelB;
uniform float uSelMix;
varying float vXrayAlpha;
varying float vSel;
float xrEq(float a, float b) { return 1.0 - step(0.5, abs(a - b)); }
float xrMatch(vec2 u, vec2 s) {
  float floorOk = xrEq(u.x, s.x);
  #ifdef XRAY_CEILING
    floorOk = max(floorOk, xrEq(u.x, s.x + 1.0));
  #endif
  float lineOk = u.y < -0.5 ? 1.0 : xrEq(u.y, s.y);
  return floorOk * lineOk;
}
`;

const VERT_BODY = /* glsl */ `
vSel = mix(xrMatch(aUnit, uSelA), xrMatch(aUnit, uSelB), uSelMix);
vXrayAlpha = mix(1.0, mix(uGhost, 1.0, vSel), uXray);
`;

const FRAG_DECL = /* glsl */ `
uniform float uXray;
uniform vec3 uGlow;
uniform vec3 uGhostColor;
varying float vXrayAlpha;
varying float vSel;
`;

export function patchXray<T extends THREE.Material>(material: T, opts: PatchOptions = {}): T {
  material.transparent = true; // fixed at creation — flipping it later would re-sort/recompile.
  // Built-in materials honour `defines` at runtime even though the base type doesn't declare it.
  const withDefines = material as T & { defines?: Record<string, string> };
  const defines: Record<string, string> = { ...(withDefines.defines ?? {}) };
  if (opts.ceiling) defines.XRAY_CEILING = "";
  if (opts.glow) defines.XRAY_GLOW = "";
  withDefines.defines = defines;

  material.onBeforeCompile = (shader) => {
    // Share the uniform objects by reference: one write updates every patched program.
    Object.assign(shader.uniforms, xrayUniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_DECL}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAG_DECL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uGhostColor, (1.0 - vSel) * uXray * 0.75);
        #ifdef XRAY_GLOW
          diffuseColor.rgb = mix(diffuseColor.rgb, uGlow, vSel * uXray * 0.7);
        #endif`,
      )
      .replace("#include <opaque_fragment>", `diffuseColor.a *= vXrayAlpha;\n#include <opaque_fragment>`);
  };
  // Distinct cache key per variant so three doesn't reuse an unpatched program.
  const key = `xray:${opts.ceiling ? 1 : 0}${opts.glow ? 1 : 0}:${material.type}`;
  material.customProgramCacheKey = () => key;
  return material;
}

/** Writes the `aUnit` instanced attribute onto a geometry. */
export function setUnitAttribute(geometry: THREE.BufferGeometry, data: Float32Array): void {
  geometry.setAttribute("aUnit", new THREE.InstancedBufferAttribute(data, 2));
}

export const NO_UNIT = -10;
