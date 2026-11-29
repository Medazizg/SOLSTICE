"use client";

/**
 * LAYER 0 — dusk environment. 6 draw calls, no lights, never raycast:
 *   sky dome (1) · skyline × 3 parallax layers (3) · water (1) · dust motes (1)
 * Per tier (lib/quality): motes all / half / none; LOW swaps the water shader for a flat fogged
 * plane and the sky shader for a static equirect image baked from the same maths
 * (scripts/make-sky.mjs → /textures/sky/dusk.webp, 9 KB, fetched only when LOW is in use).
 * Fog (FogExp2) is the atmosphere; its colour object is shared with the sky + water shaders so
 * the horizon can never drift from it. Density drops to 0 outside the tower view (plan stage
 * shares the scene) — a uniform write, no shader recompile.
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FOG_DENSITY, FOG_HEX, SKY_GLSL, SUN_AZIMUTH, skyUniforms } from "@/lib/atmosphere";
import { TIERS } from "@/lib/quality";
import { useExperience } from "@/store/experience";

const NO_RAYCAST = () => null;
const WATER_Y = -0.6; // just under the plaza deck (top at y=0) — no z-fighting with it

// ── 1. SKY ───────────────────────────────────────────────────────────────────

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // depth = far plane: the dome can never occlude anything
}`;

const skyFrag = /* glsl */ `
${SKY_GLSL}
varying vec3 vDir;
void main() {
  vec3 dir = normalize(vDir);
  // No tone mapping (fog is mixed in after it), but the same colour-space step three applies to
  // the fogColor uniform: sRGB on screen (low tier), linear into the composer buffer.
  gl_FragColor = vec4(skyGradient(dir) + sunGlow(dir) * step(0.0, dir.y + 0.004), 1.0);
  #include <colorspace_fragment>
}`;

// ── 3. SKYLINE ───────────────────────────────────────────────────────────────

interface LayerSpec {
  radius: number;
  minH: number;
  maxH: number;
  minW: number;
  maxW: number;
  /** 0 = pure silhouette colour, 1 = fog colour. Further back → lighter (aerial perspective). */
  aerial: number;
  dots: number;
  dot: number;
  landmarks: number;
}

// Rings behind the hero orbit (camera ≤ ~500 m out incl. portrait/intro), on the bay side.
const LAYERS: LayerSpec[] = [
  { radius: 650, minH: 14, maxH: 95, minW: 10, maxW: 32, aerial: 0.1, dots: 70, dot: 1.4, landmarks: 0 },
  { radius: 950, minH: 22, maxH: 150, minW: 14, maxW: 44, aerial: 0.3, dots: 55, dot: 2.0, landmarks: 1 },
  { radius: 1350, minH: 30, maxH: 210, minW: 18, maxW: 60, aerial: 0.52, dots: 40, dot: 2.8, landmarks: 2 },
];
const ARC = THREE.MathUtils.degToRad(250); // skyline span, centred on the sun; the far side stays open sea
const SUN_GAP = 0.2; // rad either side of the sun: open water, so the sun sets clear of the skyline
const SILHOUETTE = new THREE.Color("#0c0a14");
const WINDOW = new THREE.Color("#FFC98A").multiplyScalar(2.2); // HDR → catches the bloom pass

function makeSkylineLayer(spec: LayerSpec, index: number, fog: THREE.Color, material: THREE.Material): THREE.Mesh {
  let seed = 4211 + index * 7919;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const base = SILHOUETTE.clone().lerp(fog, spec.aerial);
  const parts: THREE.BufferGeometry[] = [];
  const buildings: { theta: number; r: number; w: number; d: number; h: number }[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();

  const push = (geo: THREE.BufferGeometry, color: THREE.Color) => {
    geo.deleteAttribute("normal");
    geo.deleteAttribute("uv");
    const n = geo.attributes.position!.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) color.toArray(col, i * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    parts.push(geo);
  };
  const place = (geo: THREE.BufferGeometry, theta: number, r: number, y: number, sx: number, sy: number, sz: number) => {
    // rotY = theta → local +z points away from the tower; faces and dots stay square to the centre.
    q.setFromAxisAngle(up, theta);
    m.compose(new THREE.Vector3(Math.sin(theta) * r, y, Math.cos(theta) * r), q, new THREE.Vector3(sx, sy, sz));
    geo.applyMatrix4(m);
    return geo;
  };

  let theta = SUN_AZIMUTH - ARC / 2;
  const end = SUN_AZIMUTH + ARC / 2;
  while (theta < end) {
    const w = spec.minW + rnd() * (spec.maxW - spec.minW);
    const off = Math.abs(THREE.MathUtils.euclideanModulo(theta - SUN_AZIMUTH + Math.PI, Math.PI * 2) - Math.PI);
    const open = THREE.MathUtils.smoothstep(off, SUN_GAP, SUN_GAP * 2.2); // 0 at the sun → 1 clear of it
    const cluster = 0.5 + 0.5 * Math.sin(theta * 3.7 + index * 1.9); // downtown clusters
    const h = (spec.minH + rnd() * (spec.maxH - spec.minH) * (0.3 + 0.7 * cluster)) * open;
    if (h > 4) {
      const d = w * (0.7 + rnd() * 0.6);
      const r = spec.radius + (rnd() - 0.5) * spec.radius * 0.06;
      buildings.push({ theta, r, w, d, h });
      c.copy(base).multiplyScalar(0.9 + rnd() * 0.2);
      // Boxes sink 6 m below the water line: no gaps at the base from any camera height.
      push(place(new THREE.BoxGeometry(1, 1, 1), theta, r, (h - 6) / 2, w, h + 6, d), c);
    }
    theta += (w * (0.85 + rnd() * 0.6)) / spec.radius;
  }

  // Landmark supertalls: two stacked setbacks, still just boxes.
  for (let k = 0; k < spec.landmarks; k++) {
    const t = SUN_AZIMUTH + (k % 2 === 0 ? -1 : 1) * (0.55 + rnd() * 0.5);
    const w = spec.minW * 0.9;
    const h = spec.maxH * (1.45 + rnd() * 0.35);
    c.copy(base).multiplyScalar(0.95);
    push(place(new THREE.BoxGeometry(1, 1, 1), t, spec.radius, h * 0.35 - 3, w * 1.6, h * 0.7 + 6, w * 1.6), c);
    push(place(new THREE.BoxGeometry(1, 1, 1), t, spec.radius, h * 0.82, w, h * 0.36, w), c);
    push(place(new THREE.BoxGeometry(1, 1, 1), t, spec.radius, h * 1.05, w * 0.18, h * 0.12, w * 0.18), c); // spire
    buildings.push({ theta: t, r: spec.radius, w: w * 1.6, d: w * 1.6, h: h * 0.7 });
  }

  // Warm window dots on the tower-facing side of random buildings.
  for (let k = 0; k < spec.dots && buildings.length; k++) {
    const b = buildings[Math.floor(rnd() * buildings.length)]!;
    const along = (rnd() - 0.5) * b.w * 0.8;
    const dt = along / b.r;
    const y = 3 + rnd() * Math.max(1, b.h - 6);
    const g = place(new THREE.PlaneGeometry(1, 1), b.theta + dt, b.r - b.d / 2 - 0.4, y, spec.dot, spec.dot * 0.7, 1);
    // Plane faces +z (away from the tower) after `place`; flip it to face the centre.
    g.index && g.setIndex(Array.from(g.index.array).reverse());
    push(g, c.copy(WINDOW).multiplyScalar(0.6 + rnd() * 0.6));
  }

  const geometry = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(geometry!, material);
  mesh.name = `skyline_${index}`;
  mesh.raycast = NO_RAYCAST;
  mesh.renderOrder = -5 + index * -1; // far → near
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// ── 4. WATER ─────────────────────────────────────────────────────────────────

/** Tileable ripple normal map from integer-frequency sines (no download). */
function makeRippleNormals(size = 256): THREE.DataTexture {
  const hgt = new Float32Array(size * size);
  const waves = [
    [3, 1, 1.0, 0.3], [1, 4, 0.8, 1.7], [5, -2, 0.5, 2.9], [-7, 3, 0.35, 4.1], [9, 8, 0.22, 0.9], [-12, 5, 0.15, 5.3],
  ] as const;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (const [kx, ky, a, p] of waves) v += a * Math.sin(((kx * x + ky * y) / size) * Math.PI * 2 + p);
      hgt[y * size + x] = v;
    }
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => hgt[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const n = new THREE.Vector3((at(x - 1, y) - at(x + 1, y)) * 2, (at(x, y - 1) - at(x, y + 1)) * 2, 1).normalize();
      const i = (y * size + x) * 4;
      data[i] = (n.x * 0.5 + 0.5) * 255;
      data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const waterVert = /* glsl */ `
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const waterFrag = /* glsl */ `
${SKY_GLSL}
uniform sampler2D uNormal;
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uPool;
varying vec3 vWorld;
#include <fog_pars_fragment>
void main() {
  vec2 p = vWorld.xz;
  vec3 n1 = texture2D(uNormal, p * 0.011 + vec2(uTime * 0.0045, uTime * 0.003)).xyz * 2.0 - 1.0;
  vec3 n2 = texture2D(uNormal, p * 0.029 + vec2(-uTime * 0.007, uTime * 0.0055)).xyz * 2.0 - 1.0;
  vec2 ripple = (n1.xy + n2.xy) * 0.12;
  vec3 N = normalize(vec3(ripple.x, 1.0, ripple.y));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y); // ripples must never reflect the under-horizon fog band

  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 col = mix(uDeep, skyGradient(R), fres);

  // Sun: tight glints + a soft streak that runs from the horizon toward the viewer.
  float sd = max(dot(R, uSunDir), 0.0);
  float glint = pow(sd, 900.0) * 5.0 + pow(sd, 120.0) * 0.3;
  float az = 1.0 - dot(normalize(R.xz), normalize(uSunDir.xz));
  float streak = exp(-az * 380.0) * (1.0 - smoothstep(0.0, 0.32, R.y)) * 0.45;
  col += uSun * (glint + streak * (0.6 + 0.4 * n1.x));

  // Warm light pool under the tower.
  float pool = 1.0 - smoothstep(0.0, 110.0, length(p));
  col += uPool * pool * pool;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// ── 5. DUST MOTES ────────────────────────────────────────────────────────────

const MOTES = 400;
const MOTE_TOP = 220;

function makeDotTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function makeMoteGeometry(): THREE.BufferGeometry {
  let seed = 99;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const pos = new Float32Array(MOTES * 3);
  const seeds = new Float32Array(MOTES);
  for (let i = 0; i < MOTES; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 30 + Math.sqrt(rnd()) * 450;
    pos[i * 3] = Math.sin(a) * r;
    pos[i * 3 + 1] = rnd() * MOTE_TOP;
    pos[i * 3 + 2] = Math.cos(a) * r;
    seeds[i] = rnd();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, MOTE_TOP / 2, 0), 520);
  return g;
}

const moteVert = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uScale;
uniform float uMaxPx;
varying float vAlpha;
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  p.x += sin(uTime * 0.06 + aSeed * 6.283) * 7.0;
  p.z += cos(uTime * 0.045 + aSeed * 11.0) * 7.0;
  p.y = mod(p.y + uTime * (0.5 + aSeed * 0.9), ${MOTE_TOP.toFixed(1)});
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = min((0.7 + aSeed * 0.9) * uScale / -mvPosition.z, uMaxPx);
  gl_Position = projectionMatrix * mvPosition;
  vAlpha = smoothstep(0.0, 18.0, p.y) * (1.0 - smoothstep(${(MOTE_TOP - 30).toFixed(1)}, ${MOTE_TOP.toFixed(1)}, p.y));
  #include <fog_vertex>
}`;

const moteFrag = /* glsl */ `
uniform sampler2D uDot;
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
#include <fog_pars_fragment>
void main() {
  float a = texture2D(uDot, gl_PointCoord).a * uOpacity * vAlpha;
  #ifdef FOG_EXP2
    // Additive: fade with the fog instead of mixing towards fogColor (which would ADD haze).
    a *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #endif
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

// ─────────────────────────────────────────────────────────────────────────────

export function Backplate() {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const sky = useRef<THREE.Mesh>(null);

  const env = useMemo(() => {
    const fog = new THREE.FogExp2(FOG_HEX, FOG_DENSITY);
    const shared = skyUniforms(fog.color); // the SAME Color object as the fog → cannot drift

    const skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      uniforms: shared,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    const skylineMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
    const skyline = LAYERS.map((l, i) => makeSkylineLayer(l, i, fog.color, skylineMat));

    const normals = makeRippleNormals();
    const waterUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    Object.assign(waterUniforms, shared, {
      uNormal: { value: normals },
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color("#0b0d1a") },
      uPool: { value: new THREE.Color(1.0, 0.79, 0.54).multiplyScalar(0.42) },
    });
    const waterMat = new THREE.ShaderMaterial({ vertexShader: waterVert, fragmentShader: waterFrag, uniforms: waterUniforms, fog: true });

    const dot = makeDotTexture();
    const moteUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
    Object.assign(moteUniforms, {
      uDot: { value: dot },
      uTime: { value: 0 },
      uScale: { value: 800 },
      uMaxPx: { value: 24 },
      uColor: { value: new THREE.Color("#ffd9ae") },
      uOpacity: { value: 0.12 },
    });
    const moteMat = new THREE.ShaderMaterial({
      vertexShader: moteVert,
      fragmentShader: moteFrag,
      uniforms: moteUniforms,
      fog: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const motes = new THREE.Points(makeMoteGeometry(), moteMat);
    motes.name = "dust_motes";
    motes.raycast = NO_RAYCAST;
    motes.renderOrder = 6;

    // LOW tier stand-ins: no per-pixel sky maths, no ripple/reflection shader.
    const skyImageMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false, color: fog.color });
    const flatWaterMat = new THREE.MeshBasicMaterial({ color: "#5a3f45", fog: true });

    return { fog, skyMat, skyImageMat, skyRequested: false, skyline, skylineMat, normals, waterMat, flatWaterMat, waterUniforms, dot, motes, moteMat, moteUniforms, t: 0 };
  }, []);
  const water = useRef<THREE.Mesh>(null);

  // Layout effect, not effect: fog is part of every program's key, so it must be on the scene
  // before <Precompile/> compiles them (else each one recompiles with fog on the first frame).
  useLayoutEffect(() => {
    scene.fog = env.fog;
    scene.background = new THREE.Color("#0A0C10"); // plan stage backdrop; the dome covers it on the tower
    return () => {
      scene.fog = null;
      env.skyMat.dispose();
      for (const m of env.skyline) m.geometry.dispose();
      env.skylineMat.dispose();
      env.normals.dispose();
      env.waterMat.dispose();
      env.flatWaterMat.dispose();
      env.skyImageMat.map?.dispose();
      env.skyImageMat.dispose();
      env.dot.dispose();
      env.motes.geometry.dispose();
      env.moteMat.dispose();
    };
  }, [scene, env]);

  // Compile the LOW stand-ins up front, so a runtime downgrade never stalls on a shader compile.
  useEffect(() => {
    const tmp = new THREE.Scene();
    tmp.add(new THREE.Mesh(new THREE.PlaneGeometry(), env.flatWaterMat), new THREE.Mesh(new THREE.PlaneGeometry(), env.skyImageMat));
    void gl.compileAsync(tmp, new THREE.PerspectiveCamera()).finally(() => {
      for (const m of tmp.children as THREE.Mesh[]) m.geometry.dispose();
    });
  }, [gl, env]);

  useFrame(({ camera }, delta) => {
    const s = useExperience.getState();
    const tier = TIERS[s.quality];
    if (!tier.skyShader && !env.skyRequested) {
      env.skyRequested = true; // first time LOW is used: fetch the baked sky (tracked by the loader)
      new THREE.TextureLoader().load("/textures/sky/dusk.webp", (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        env.skyImageMat.map = tex;
        env.skyImageMat.color.set("#ffffff");
        env.skyImageMat.needsUpdate = true;
      });
    }
    if (sky.current) sky.current.material = tier.skyShader || !env.skyImageMat.map ? env.skyMat : env.skyImageMat;
    if (water.current) water.current.material = tier.waterShader ? env.waterMat : env.flatWaterMat;
    env.motes.visible = tier.particles > 0;
    env.motes.geometry.setDrawRange(0, Math.round(MOTES * tier.particles));

    const onTower = s.viewScene === "tower";
    env.fog.density = onTower ? FOG_DENSITY : 0; // plan shares this scene: no haze in the studio
    if (!onTower) return;
    env.t += Math.min(delta, 0.1);
    sky.current?.position.copy(camera.position); // the dome rides with the camera → infinitely far
    env.waterUniforms.uTime!.value = env.t;
    env.moteUniforms.uTime!.value = env.t;
    const cam = camera as THREE.PerspectiveCamera;
    const px = gl.domElement.height; // drawing-buffer px → size in metres at any dpr
    env.moteUniforms.uScale!.value = px / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
    env.moteUniforms.uMaxPx!.value = 12 * gl.getPixelRatio();
  });

  return (
    <group name="backplate">
      <mesh ref={sky} raycast={NO_RAYCAST} renderOrder={-10} frustumCulled={false} material={env.skyMat}>
        <sphereGeometry args={[2000, 64, 32]} />
      </mesh>
      {env.skyline.map((m) => (
        <primitive key={m.name} object={m} />
      ))}
      <mesh ref={water} raycast={NO_RAYCAST} rotation-x={-Math.PI / 2} position-y={WATER_Y} material={env.waterMat}>
        <planeGeometry args={[8000, 8000]} />
      </mesh>
      <primitive object={env.motes} />
    </group>
  );
}

