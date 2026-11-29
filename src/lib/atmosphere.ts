/**
 * Dusk atmosphere — ONE source of truth for the sky gradient, the fog and the sun, shared by
 * the sky dome, the water reflection, the skyline's aerial perspective and the dust motes.
 *
 * Fog/sky match: three applies fog AFTER tone mapping + colour-space conversion, mixing
 * towards the fogColor uniform (uploaded in the OUTPUT colour space: sRGB on screen, linear into
 * a render target). The sky shader writes the same colour at the horizon (and below it) through
 * the same colour-space step and no tone mapping, so a fully fogged object is pixel-identical to
 * the sky behind it on both render paths (composer → ACES effect, or direct → renderer ACES).
 */
import * as THREE from "three";

/**
 * FogExp2 density — the main "haze" dial. Scene scale: tower ≈ 130 m, hero camera ≈ 300 m out,
 * skyline 650–1350 m (≈ 350–1650 m from the camera), water edge 4 km. At 0.0008: tower ~6% haze,
 * near skyline 7–44%, far skyline 63–83%, water edge 100%. Raise it for a heavier sandy haze.
 * (0.0075 would fog the tower itself to ~99.8% at this scale.)
 */
export const FOG_DENSITY = 0.0008;
/** Sky colour at the horizon line == scene fog colour (shared object, see Backplate). */
export const FOG_HEX = 0xe0a66b;

export const SKY_HEX = {
  zenith: "#0B1A3A",
  upper: "#3B2F5E",
  mid: "#7A4E6E",
  horizon: "#F2A65A",
  haze: "#E8C49A",
} as const;

/** Low over the Gulf, west-north-west — behind the tower from the opening hero angle. */
export const SUN_DIR = new THREE.Vector3(-0.72, 0.035, -0.69).normalize();
export const SUN_AZIMUTH = Math.atan2(SUN_DIR.x, SUN_DIR.z);
/** HDR sun tint (linear, >1 so the disc + water streak cross the bloom threshold). */
export const SUN_COLOR = new THREE.Color("#ffb070").multiplyScalar(1.6);

/** Uniforms read by SKY_GLSL. `fog` must be the live scene.fog.color object. */
export function skyUniforms(fog: THREE.Color) {
  return {
    uFog: { value: fog },
    uHaze: { value: new THREE.Color(SKY_HEX.haze) },
    uHorizon: { value: new THREE.Color(SKY_HEX.horizon) },
    uMid: { value: new THREE.Color(SKY_HEX.mid) },
    uUpper: { value: new THREE.Color(SKY_HEX.upper) },
    uZenith: { value: new THREE.Color(SKY_HEX.zenith) },
    uSunDir: { value: SUN_DIR },
    uSun: { value: SUN_COLOR },
  };
}

/** Vertical gradient by direction Y. Exactly uFog at and below the horizon. */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uFog;
uniform vec3 uHaze;
uniform vec3 uHorizon;
uniform vec3 uMid;
uniform vec3 uUpper;
uniform vec3 uZenith;
uniform vec3 uSunDir;
uniform vec3 uSun;
vec3 skyGradient(vec3 dir) {
  float h = dir.y;
  vec3 c = mix(uFog, uHaze, smoothstep(0.0, 0.02, h));
  c = mix(c, uHorizon, smoothstep(0.01, 0.07, h));
  c = mix(c, uMid, smoothstep(0.05, 0.2, h));
  c = mix(c, uUpper, smoothstep(0.16, 0.42, h));
  c = mix(c, uZenith, smoothstep(0.35, 0.85, h));
  return c;
}
vec3 sunGlow(vec3 dir) {
  float d = max(dot(dir, uSunDir), 0.0);
  float disc = smoothstep(0.99972, 0.99986, d);            // soft-edged disc, ~1.3 deg across
  float halo = pow(d, 420.0) * 0.9 + pow(d, 28.0) * 0.22;  // corona + wide warm bloom
  return uSun * (disc * 4.0 + halo);
}
`;
