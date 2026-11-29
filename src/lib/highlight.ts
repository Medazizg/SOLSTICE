/**
 * Brass hover highlight: hairline frame + corner ticks + faint fill, drawn in UV space on a
 * 1×1 plane. `uSize` is the plane's world size so line widths stay in metres at any scale.
 */
import * as THREE from "three";

const vert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const frag = /* glsl */ `
uniform float uOpacity;
uniform float uFill;
uniform vec3 uColor;
uniform vec2 uSize;
uniform float uTick;
varying vec2 vUv;
void main() {
  vec2 p = vUv * uSize;
  vec2 d = min(p, uSize - p);
  float edge = min(d.x, d.y);
  float aa = fwidth(edge);
  float line = 1.0 - smoothstep(0.03, 0.03 + aa * 1.5, edge);
  float tickX = step(d.x, uTick) * (1.0 - smoothstep(0.09, 0.09 + aa, d.y));
  float tickY = step(d.y, uTick * 0.5) * (1.0 - smoothstep(0.09, 0.09 + aa, d.x));
  float ticks = max(tickX, tickY);
  float fill = uFill * (0.6 + 0.4 * (1.0 - vUv.y));
  float a = max(max(line * 0.9, ticks), fill) * uOpacity;
  gl_FragColor = vec4(uColor * (1.0 + ticks * 1.5), a);
}`;

export interface HighlightHandle {
  material: THREE.ShaderMaterial;
  uniforms: {
    uOpacity: { value: number };
    uFill: { value: number };
    uColor: { value: THREE.Color };
    uSize: { value: THREE.Vector2 };
    uTick: { value: number };
  };
}

export function createHighlight(width: number, height: number, opts: { fill?: number; tick?: number } = {}): HighlightHandle {
  const uniforms = {
    uOpacity: { value: 0 },
    uFill: { value: opts.fill ?? 0.1 },
    uColor: { value: new THREE.Color("#C9A227") },
    uSize: { value: new THREE.Vector2(width, height) },
    uTick: { value: opts.tick ?? 1.4 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  return { material, uniforms };
}
