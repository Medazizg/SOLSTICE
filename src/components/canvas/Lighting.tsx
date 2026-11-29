"use client";

/**
 * Lighting for both looks, switched by the rendered scene. One renderer and one scene serve the
 * tower and the plan, so each look's lights stay mounted and only their INTENSITIES change: the
 * light count is part of every lit program, and changing it would recompile them all.
 *
 *   tower  procedural dusk IBL + cool hemisphere + warm sun, exposure 1.1, opaque ink clear
 *   plan   high-key architectural scale model:
 *            ambient #EFD9E4 1.15 (the pink fill is the trick) · hemisphere #FFF6EE / #E8D2DC 0.9
 *            · one warm key #FFF4E6 2.4 · bright interior IBL · exposure 1.45 · transparent clear,
 *            so the CSS gradient behind the canvas is the background (0 draw calls)
 *          No real-time shadows: ContactShadows + lavender AO decals (canvas/plan/PlanStage).
 *
 * Both environments are baked ONCE from light formers (emissive cards) into same-sized PMREM maps
 * before <Precompile/> runs. Swapping two maps of the same size is a uniform change, not a
 * recompile, and nothing is downloaded. (drei's <Environment preset> fetches an HDR from a CDN at
 * runtime and builds its PMREM on the first frame, recompiling every env-lit program
 * synchronously: about 1.1 s measured.)
 */
import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { DEBUG } from "@/lib/debug";
import { PLAN_ORIGIN } from "@/lib/plan";
import { useExperience } from "@/store/experience";

interface Former {
  form: "rect" | "circle";
  intensity: number;
  color: string;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale: [number, number, number] | number;
}

const DUSK: { background: string; formers: Former[] } = {
  background: "#07090d",
  formers: [
    // Sunset band low on the bay horizon
    { form: "rect", intensity: 3, color: "#ff9e5e", position: [-6, 0.6, -6], rotation: [0, Math.PI / 4, 0], scale: [14, 1.4, 1] },
    { form: "rect", intensity: 1.4, color: "#f2c38f", position: [-8, 2.2, -2], rotation: [0, Math.PI / 2, 0], scale: [10, 0.6, 1] },
    // Cool twilight dome
    { form: "circle", intensity: 0.9, color: "#7FA8C9", position: [0, 9, 0], rotation: [Math.PI / 2, 0, 0], scale: 12 },
    // Vertical strips → long specular streaks down the curtain wall
    ...[-3, 0, 3].map((x): Former => ({ form: "rect", intensity: 0.8, color: "#dfe8f2", position: [x * 2, 2, 8], rotation: [0, Math.PI, 0], scale: [0.4, 8, 1] })),
    // Warm city bounce from below the horizon
    { form: "rect", intensity: 0.5, color: "#C9A227", position: [0, -3, 0], rotation: [-Math.PI / 2, 0, 0], scale: [20, 20, 1] },
  ],
};

/** A bright, soft interior: warm-white room, a big cool window wall, warm ceiling, pink floor bounce. */
const STUDIO: { background: string; formers: Former[] } = {
  background: "#efe6e3",
  formers: [
    { form: "rect", intensity: 1.6, color: "#e4eef8", position: [0, 2, 9], rotation: [0, Math.PI, 0], scale: [18, 6, 1] }, // window wall
    { form: "rect", intensity: 1.2, color: "#fff6ee", position: [0, 9, 0], rotation: [Math.PI / 2, 0, 0], scale: [16, 16, 1] }, // ceiling
    { form: "rect", intensity: 0.6, color: "#ece4dc", position: [0, -3, 0], rotation: [-Math.PI / 2, 0, 0], scale: [20, 20, 1] }, // floor bounce
    { form: "rect", intensity: 0.8, color: "#fff4e6", position: [-9, 3, -2], rotation: [0, Math.PI / 2, 0], scale: [8, 5, 1] }, // side window
  ],
};

function bakeEnvironment(gl: THREE.WebGLRenderer, look: { background: string; formers: Former[] }): THREE.WebGLRenderTarget {
  const env = new THREE.Scene();
  env.background = new THREE.Color(look.background);
  const rect = new THREE.PlaneGeometry(1, 1);
  const circle = new THREE.RingGeometry(0, 1, 64);
  const materials: THREE.Material[] = [];
  for (const f of look.formers) {
    // Same as drei's Lightformer: unlit, double-sided, colour × intensity, no tone mapping.
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(f.color).multiplyScalar(f.intensity), side: THREE.DoubleSide, toneMapped: false });
    materials.push(m);
    const mesh = new THREE.Mesh(f.form === "rect" ? rect : circle, m);
    mesh.position.set(...f.position);
    if (f.rotation) mesh.rotation.set(...f.rotation);
    if (typeof f.scale === "number") mesh.scale.setScalar(f.scale);
    else mesh.scale.set(...f.scale);
    env.add(mesh);
  }
  const pmrem = new THREE.PMREMGenerator(gl);
  // Same size for both looks: the env map's size is part of the program key.
  const target = pmrem.fromScene(env, 0, 0.1, 100, { size: 256 });
  pmrem.dispose();
  rect.dispose();
  circle.dispose();
  for (const m of materials) m.dispose();
  return target;
}

/**
 * Per-look renderer settings. `lights` scales the plan rig; its colours and ratios stay as briefed
 * (ambient 1.15 : hemisphere 0.9 : key 2.4).
 *
 * Plan level, measured (ACES, exposure 1.45, swatches sampled from screenshots):
 *   lights 1.0, env 0.55  wall #F1EEEE  floor #F0E5D5  everything clips toward white, AO washes out
 *   lights 0.55, env 0.25 wall #E2DDDB (shaded face; lit faces read white)  floor #E0CCB1  ← chosen
 *   lights 0.45, env 0.2  floor #D8C1A3 is closest to #D7B894, but the walls start to read grey
 * ACES compresses highlights, so near-white walls and a honey floor can't both sit on their
 * albedos; 0.55 keeps the walls white and the floor visibly honey.
 */
const LOOK = {
  tower: { exposure: 1.1, envIntensity: 0.85, clearAlpha: 1, lights: 1, fill: 1 },
  /** `fill` scales ambient + hemisphere only (lower = more shading from the key). */
  plan: { exposure: 1.45, envIntensity: 0.25, clearAlpha: 0, lights: 0.55, fill: 1 },
};
/** Debug only: `__planLook` in the console tunes the plan look live (exposure, envIntensity, lights). */
if (typeof window !== "undefined" && DEBUG) Object.assign(window, { __planLook: LOOK.plan });

/**
 * Plan fill colours: near-neutral white. Under Neutral tone mapping the old pink fill
 * (#EFD9E4 / #E8D2DC) tinted every wall and fabric pink, and an all-warm rig pushed walls yellow
 * and the oak orange. Only the key (#FFF4E6) stays warm; the pink lives in the CSS background and
 * the lavender occlusion. Materials then render close to their own palette values.
 */
const PLAN_FILL = { ambient: "#FBFAF8", sky: "#FFFCF8", ground: "#F1EEEB" };

export function Lighting() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const envs = useRef<{ dusk: THREE.WebGLRenderTarget; studio: THREE.WebGLRenderTarget } | null>(null);
  const towerBg = useRef<THREE.Scene["background"]>(null);

  const tower = { hemi: useRef<THREE.HemisphereLight>(null), sun: useRef<THREE.DirectionalLight>(null), rim: useRef<THREE.DirectionalLight>(null) };
  const plan = { ambient: useRef<THREE.AmbientLight>(null), hemi: useRef<THREE.HemisphereLight>(null), key: useRef<THREE.DirectionalLight>(null) };
  const keyTarget = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.copy(PLAN_ORIGIN);
    o.updateMatrixWorld();
    return o;
  }, []);

  useLayoutEffect(() => {
    const dusk = bakeEnvironment(gl, DUSK);
    const studio = bakeEnvironment(gl, STUDIO);
    envs.current = { dusk, studio };
    scene.environment = dusk.texture;
    scene.environmentIntensity = LOOK.tower.envIntensity;
    return () => {
      if (scene.environment === dusk.texture || scene.environment === studio.texture) scene.environment = null;
      dusk.dispose();
      studio.dispose();
      envs.current = null;
    };
  }, [gl, scene]);

  useFrame(() => {
    const s = useExperience.getState();
    const onPlan = s.viewScene === "plan";
    const look = onPlan ? LOOK.plan : LOOK.tower;
    const e = envs.current;
    if (e) {
      const want = onPlan ? e.studio.texture : e.dusk.texture;
      if (scene.environment !== want) scene.environment = want;
    }
    scene.environmentIntensity = look.envIntensity;
    // Read by the composer's ACES effect (and by the renderer's own ACES on the LOW tier).
    gl.toneMappingExposure = look.exposure;
    gl.setClearAlpha(look.clearAlpha);
    // The plan shows the CSS gradient through a transparent clear; the tower keeps its ink.
    if (scene.background && !onPlan) towerBg.current = scene.background;
    scene.background = onPlan ? null : (towerBg.current ?? scene.background);

    const t = onPlan ? 0 : 1;
    const p = onPlan ? LOOK.plan.lights : 0;
    if (tower.hemi.current) tower.hemi.current.intensity = 0.35 * t;
    if (tower.sun.current) tower.sun.current.intensity = 1.6 * t;
    if (tower.rim.current) tower.rim.current.intensity = 0.25 * t;
    if (plan.ambient.current) plan.ambient.current.intensity = 1.15 * p * LOOK.plan.fill;
    if (plan.hemi.current) plan.hemi.current.intensity = 0.9 * p * LOOK.plan.fill;
    if (plan.key.current) plan.key.current.intensity = 2.4 * p;
  });

  return (
    <>
      {/* Tower: dusk */}
      <hemisphereLight ref={tower.hemi} args={["#5a6e8c", "#0A0C10", 0.35]} />
      <directionalLight ref={tower.sun} position={[-220, 70, -200]} intensity={1.6} color="#ffb47a" />
      <directionalLight ref={tower.rim} position={[160, 120, 180]} intensity={0.25} color="#7FA8C9" />
      {/* Plan: high key. Intensities start at 0 and are switched per view above. */}
      <ambientLight ref={plan.ambient} intensity={0} color={PLAN_FILL.ambient} />
      <hemisphereLight ref={plan.hemi} args={[PLAN_FILL.sky, PLAN_FILL.ground, 0]} />
      <directionalLight
        ref={plan.key}
        position={[PLAN_ORIGIN.x + 10, PLAN_ORIGIN.y + 16, PLAN_ORIGIN.z + 8]}
        target={keyTarget}
        intensity={0}
        color="#FFF4E6"
      />
    </>
  );
}
