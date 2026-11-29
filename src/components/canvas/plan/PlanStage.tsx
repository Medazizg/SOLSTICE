"use client";

/**
 * PLAN state — procedural dollhouse for the selected unit, styled as a bright, high-key
 * architectural scale model on the tower's dusk-ink stage (painted MDF / plaster, warm-taupe occlusion, a floor-to-ceiling glass
 * wall with cool daylight behind it). Lights and exposure for this look live in canvas/Lighting.tsx.
 *
 * Visual (LAYER 1, never raycast), allocated ONCE at max capacity so changing unit only rewrites
 * instance buffers. Every furniture piece is a composite (lib/plan → Furniture kit), but repeated
 * parts never cost extra draws — everything is instanced:
 *   · one InstancedMesh per surface (oak · travertine · wood · linen · plaster · brass) sharing one
 *     bevelled-box geometry → 6 draws (boxes of every piece, doors, seams, mullions…)
 *   · round parts: cylinders (matte) · cylinders (metal) · pot cones · lamp/pendant shades
 *     (emissive) · foliage icosahedra → 5 draws
 *   · glass (panes, balustrade, shower screens) · contact-AO decals (one per piece) → 2 draws
 *   · ContactShadows under the slab: rendered ONCE when the plan appears, then 1 draw
 *   · daylight card behind the glass wall (1 draw, only while seen through it) · cool light pool
 *     on the floor inside the glass (1 draw)
 * No real-time shadows (no shadow pass). Interactive (LAYER 2): one invisible floor plane per room
 * inside a named group (room_living…).
 *
 * With USE_BAKED and a bake registered for this unit's line, <BakedPlan> replaces LAYER 1.
 */
import { ContactShadows, useTexture } from "@react-three/drei";
import { type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import * as easing from "maath/easing";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { bakedPlanFor } from "@/lib/baked";
import { createHighlight } from "@/lib/highlight";
import { isReducedMotion } from "@/lib/motion";
import {
  CAP_MAT,
  FFL,
  FINISH_MAT,
  MULLION_MAT,
  MULLION_SPACING,
  type Mat,
  PLAN_ORIGIN,
  type PlanLayout,
  type PrimKind,
  type RoomId,
  SILL_MAT,
  SURFACES,
  type Surface,
  WALL_H,
  WALL_MAT,
  type WallSeg,
  cutTarget,
  getPlanLayout,
} from "@/lib/plan";
import {
  configureSurfaceTextures,
  instanceGeometry,
  makeBevelBoxGeometry,
  makeContactMaterial,
  makeSurfaceMaterial,
  patchPlanSurface,
  surfaceTextureUrls,
} from "@/lib/planMaterials";
import { tapRoom } from "@/lib/navigation";
import { markPlanReady } from "@/lib/planAssets";
import { registerPlanExport } from "@/lib/planExport";
import { cameraDirXZ } from "@/lib/planOrbit";
import { useExperience } from "@/store/experience";
import { BakedPlan } from "./BakedPlan";

/** Instance capacity per surface (+ glass, contact decals, round primitives). */
const CAPACITY: Record<Surface | "glass", number> = { oak: 24, travertine: 64, wood: 192, linen: 128, plaster: 224, brass: 8, glass: 32 };
const PRIM_CAPACITY: Record<PrimKind, number> = { cyl: 128, metal: 64, pot: 16, shade: 16, leaf: 48 };
const CONTACT_MAX = 256;
const CONTACT_Y = FFL + 0.018; // just above a rug, so furniture standing on it still gets AO
const NO_RAYCAST = () => null;
const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
/** Glass wall #BFDCF2; the terrace balustrade a touch lighter. Material is white, tint per instance. */
const GLASS_MAT: Mat = { surface: "plaster", color: "#BFDCF2", rough: 1, radius: 0.002, grunge: 0, glow: 0 };
const RAIL_GLASS_MAT: Mat = { ...GLASS_MAT, color: "#D6E6F4" };

const planLive = () => {
  const s = useExperience.getState();
  return s.loaderDone && s.viewScene === "plan" && s.mode === "plan";
};

type MeshKey = Surface | "glass";

interface SurfaceMesh {
  mesh: THREE.InstancedMesh;
  surf: THREE.InstancedBufferAttribute;
  uvRot: THREE.InstancedBufferAttribute;
}

interface PlanMeshes {
  base: THREE.BufferGeometry;
  byKey: Record<MeshKey, SurfaceMesh>;
  prims: Record<PrimKind, THREE.InstancedMesh>;
  contact: { mesh: THREE.InstancedMesh; foot: THREE.InstancedBufferAttribute };
  materials: THREE.Material[];
}

interface Slot {
  key: MeshKey;
  index: number;
}

interface WallInst {
  seg: WallSeg;
  h: number;
  body: Slot;
  cap: Slot | null;
  /** Glazing only: white mullions every ~1.2 m, end posts included; they follow the cutaway. */
  mullions: Slot[];
}

const MULLION_W = 0.06;
/** Underside of the slab: the model "stands on the table" here (ContactShadows plane). */
const TABLE_Y = -0.43;

/**
 * Sky card: a flat gradient standing just beyond the terrace edge, behind the glass wall, in the
 * tower's dusk (plum sky above a gold horizon), so the view through the glass matches the tower.
 * Vertex colours top → bottom #5E4258 → #D9A06E; unlit, no tone mapping.
 */
function makeDaylightGeometry(): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 1, 1);
  const top = new THREE.Color("#5E4258");
  const bottom = new THREE.Color("#D9A06E");
  const pos = g.getAttribute("position") as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const c = pos.getY(i) > 0 ? top : bottom;
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** Cool light pool on the floor just inside the glass: #CBDDF0 at 0.2, fading into the room. */
function makePoolMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "plan_light_pool",
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -6,
    toneMapped: false,
    uniforms: { uColor: { value: new THREE.Color("#CBDDF0") }, uOpacity: { value: 0.2 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float fade = 1.0 - smoothstep(0.0, 1.0, vUv.y);           // strongest at the glass
        float ends = smoothstep(0.0, 0.03, vUv.x) * smoothstep(1.0, 0.97, vUv.x);
        gl_FragColor = vec4(uColor, uOpacity * fade * ends);
      }`,
  });
}

function makeInstanced(base: THREE.BufferGeometry, material: THREE.Material, max: number, name: string): SurfaceMesh {
  const { geometry, surf, uvRot } = instanceGeometry(base, max);
  const mesh = new THREE.InstancedMesh(geometry, material, max);
  mesh.name = name;
  mesh.raycast = NO_RAYCAST;
  mesh.frustumCulled = false; // tiny model, bounds change per unit — skip stale-bounds bugs
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); // walls animate (cutaway)
  mesh.setColorAt(0, new THREE.Color("#ffffff")); // allocate instanceColor up-front → stable program
  mesh.count = 0;
  return { mesh, surf, uvRot };
}

/** Unit primitives: radius 1, height 1 along +Y, centred. Pot widens upward, shades narrow upward. */
function primGeometry(kind: PrimKind): THREE.BufferGeometry {
  switch (kind) {
    case "pot":
      return new THREE.CylinderGeometry(1, 0.8, 1, 24, 1); // r 0.16 → 0.20 at scale 0.20
    case "shade":
      return new THREE.CylinderGeometry(0.42, 1, 1, 28, 1);
    case "leaf":
      return new THREE.IcosahedronGeometry(1, 1);
    default:
      return new THREE.CylinderGeometry(1, 1, 1, 20, 1);
  }
}

function primMaterial(kind: PrimKind): THREE.MeshStandardMaterial {
  switch (kind) {
    case "metal":
      return new THREE.MeshStandardMaterial({ name: "plan_metal", color: "#ffffff", metalness: 0.6, roughness: 0.35 });
    case "shade":
      return new THREE.MeshStandardMaterial({ name: "plan_shade", color: "#ffffff", roughness: 1, emissive: "#FFD9A8", emissiveIntensity: 0.6 });
    case "leaf":
      return new THREE.MeshStandardMaterial({ name: "plan_leaf", color: "#ffffff", roughness: 0.9, flatShading: true });
    case "pot":
      return new THREE.MeshStandardMaterial({ name: "plan_pot", color: "#ffffff", roughness: 0.9 });
    default:
      return new THREE.MeshStandardMaterial({ name: "plan_cyl", color: "#ffffff", roughness: 0.8 });
  }
}

function makeMeshes(tex: Record<string, THREE.Texture>, maxAnisotropy: number): PlanMeshes {
  const base = makeBevelBoxGeometry();
  const materials: THREE.Material[] = [];
  const byKey = {} as Record<MeshKey, SurfaceMesh>;
  for (const s of SURFACES) {
    const m = makeSurfaceMaterial(s, tex, maxAnisotropy);
    materials.push(m);
    byKey[s] = makeInstanced(base, m, CAPACITY[s], `plan_${s}`);
  }
  const glassMat = patchPlanSurface(
    new THREE.MeshStandardMaterial({ name: "glass", color: "#ffffff", roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false }),
    { textured: false },
  );
  materials.push(glassMat);
  byKey.glass = makeInstanced(base, glassMat, CAPACITY.glass, "plan_glass");
  byKey.glass.mesh.renderOrder = 2;

  const prims = {} as Record<PrimKind, THREE.InstancedMesh>;
  for (const kind of Object.keys(PRIM_CAPACITY) as PrimKind[]) {
    const mat = primMaterial(kind);
    materials.push(mat);
    const mesh = new THREE.InstancedMesh(primGeometry(kind), mat, PRIM_CAPACITY[kind]);
    mesh.name = `plan_prim_${kind}`;
    mesh.raycast = NO_RAYCAST;
    mesh.frustumCulled = false;
    mesh.setColorAt(0, new THREE.Color("#ffffff"));
    mesh.count = 0;
    prims[kind] = mesh;
  }

  const quad = new THREE.PlaneGeometry(1, 1);
  const foot = new THREE.InstancedBufferAttribute(new Float32Array(CONTACT_MAX * 4), 4);
  quad.setAttribute("aFoot", foot);
  const contactMat = makeContactMaterial();
  materials.push(contactMat);
  const contact = new THREE.InstancedMesh(quad, contactMat, CONTACT_MAX);
  contact.name = "plan_contact_ao";
  contact.raycast = NO_RAYCAST;
  contact.frustumCulled = false;
  contact.renderOrder = 1; // after opaque, before glass
  contact.count = 0;
  return { base, byKey, prims, contact: { mesh: contact, foot }, materials };
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qFlat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const _qAxisX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2); // +Y → +X
const _qAxisZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2); // +Y → +Z
const _qIdentity = new THREE.Quaternion();
const _c = new THREE.Color();
const _dir = new THREE.Vector2();
const _dirty = new Set<MeshKey>();

export function PlanStage() {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const root = useRef<THREE.Group>(null);
  // While the dollhouse is on screen its unit is frozen: a new selection (availability panel)
  // must not rebuild it under the outgoing cross-fade snapshot.
  const selectedId = useExperience((s) => s.selectedId);
  const viewScene = useExperience((s) => s.viewScene);
  const shownId = useRef(selectedId);
  if (viewScene !== "plan") shownId.current = selectedId;
  const baked = bakedPlanFor(shownId.current);
  // A baked plan was exported from one specific unit — use that layout so hit areas line up.
  const layout = getPlanLayout(baked ? baked.unitId : shownId.current);

  const urls = useMemo(() => surfaceTextureUrls(), []);
  const tex = useTexture(urls) as unknown as Record<string, THREE.Texture>;
  const meshes = useMemo<PlanMeshes>(() => {
    configureSurfaceTextures(tex, gl);
    return makeMeshes(tex, gl.capabilities.getMaxAnisotropy());
  }, [tex, gl]);

  const daylight = useMemo(() => {
    const geometry = makeDaylightGeometry();
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, fog: false });
    return { geometry, material };
  }, []);
  const daylightRef = useRef<THREE.Mesh>(null);
  const pool = useMemo(() => ({ geometry: new THREE.PlaneGeometry(1, 1), material: makePoolMaterial() }), []);
  // ContactShadows renders once (frames={1}); remount it each time the plan appears so that one
  // frame always sees the (visible) model of the unit on screen.
  const shown = viewScene === "plan";
  const hl = useMemo(() => {
    const h = createHighlight(1, 1, { fill: 0.16, tick: 0.8 });
    h.uniforms.uColor.value.set("#C9A227"); // brass accent, matches the label dots
    return h;
  }, []);
  const highlight = useRef<THREE.Mesh>(null);
  const wallInst = useRef<WallInst[]>([]);
  const hlState = useMemo(() => ({ pos: new THREE.Vector3(), scale: new THREE.Vector3(1, 1, 1), shown: false, wasShown: false }), []);

  useEffect(
    () => () => {
      for (const { mesh } of Object.values(meshes.byKey)) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      for (const mesh of Object.values(meshes.prims)) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      meshes.contact.mesh.geometry.dispose();
      meshes.contact.mesh.dispose();
      for (const m of meshes.materials) {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      }
      meshes.base.dispose();
      daylight.geometry.dispose();
      daylight.material.dispose();
      pool.geometry.dispose();
      pool.material.dispose();
      hl.material.dispose();
    },
    [meshes, daylight, pool, hl],
  );

  // Lazy-loaded (lib/planAssets): textures are in once we render. Compile every program now, in
  // parallel where the driver allows (KHR_parallel_shader_compile), and only then let the
  // façade → plan dissolve start. compile() walks from this group, so the hidden ViewGroup
  // around it doesn't matter; the scene argument supplies the lights.
  useEffect(() => {
    const g = root.current;
    if (!g) return;
    gl.compileAsync(g, camera, scene).then(markPlanReady, markPlanReady);
  }, [gl, camera, scene]);

  // Debug: window.__exportPlanGLB() downloads this layout for the Blender bake (README).
  useEffect(() => registerPlanExport(() => getPlanLayout(shownId.current), tex), [tex]);

  // Rewrite instance buffers when the unit changes (happens in facade, while the plan is hidden).
  useLayoutEffect(() => {
    writeLayout(layout, meshes, wallInst.current);
  }, [layout, meshes]);

  useFrame((_, delta) => {
    const s = useExperience.getState();
    const shown = s.viewScene === "plan";
    const justShown = shown && !hlState.wasShown;
    hlState.wasShown = shown;
    if (!shown && s.loaderDone) return; // hidden: no per-frame work
    // First frame of the plan: snap the cutaway (it's under the dissolve anyway).
    const reduced = isReducedMotion() || justShown;

    // ── dollhouse cutaway: exterior walls facing the camera drop to sill height ──
    if (!baked) {
      cameraDirXZ(_dir);
      const dirty = _dirty;
      dirty.clear();
      for (const w of wallInst.current) {
        const target = cutTarget(w.seg, _dir);
        if (target === null || Math.abs(w.h - target) < 1e-3) continue;
        easing.damp(w, "h", target, reduced ? 0.001 : 0.35, delta);
        writeWall(w, meshes);
        dirty.add(w.body.key);
        if (w.cap) dirty.add(w.cap.key);
        if (w.mullions[0]) dirty.add(w.mullions[0].key);
      }
      for (const k of dirty) meshes.byKey[k].mesh.instanceMatrix.needsUpdate = true;
    }

    // ── daylight card: only while the camera looks through the glass wall from inside (−z) ──
    const card = daylightRef.current;
    if (card) {
      cameraDirXZ(_dir); // model → camera; the camera is on the interior side when z < 0
      const o = 0.7 * THREE.MathUtils.smoothstep(-_dir.y, 0.05, 0.45); // soft: a view, not a wall
      daylight.material.opacity = o;
      card.visible = o > 0.003;
    }

    // ── room highlight: glides between rooms, persists (dimmer) on the focused room ──
    const mesh = highlight.current;
    if (!mesh) return;
    const id: RoomId | null = s.hoveredRoomId ?? s.focusedRoomId;
    const room = id ? layout.rooms.find((r) => r.id === id) : undefined;
    if (room) {
      const w = room.x1 - room.x0 - 0.12;
      const d = room.z1 - room.z0 - 0.12;
      const tp = _p.set((room.x0 + room.x1) / 2, FFL + 0.025, (room.z0 + room.z1) / 2);
      const ts = _s.set(w, d, 1);
      if (!hlState.shown) {
        hlState.pos.copy(tp);
        hlState.scale.copy(ts);
        hlState.shown = true;
      }
      easing.damp3(hlState.pos, tp, reduced ? 0.001 : 0.1, delta);
      easing.damp3(hlState.scale, ts, reduced ? 0.001 : 0.1, delta);
      mesh.position.copy(hlState.pos);
      mesh.scale.copy(hlState.scale);
      hl.uniforms.uSize.value.set(hlState.scale.x, hlState.scale.y);
    }
    const targetOpacity = !room ? 0 : s.hoveredRoomId ? 1 : 0.65;
    easing.damp(hl.uniforms.uOpacity, "value", targetOpacity, reduced ? 0.001 : 0.12, delta);
    if (hl.uniforms.uOpacity.value < 0.004) hlState.shown = false;
    mesh.visible = hl.uniforms.uOpacity.value > 0.003;
  });

  const onMove = (id: RoomId) => (e: ThreeEvent<PointerEvent>) => {
    if (!planLive() || e.pointerType !== "mouse") return; // orbiting with a finger is not hovering
    e.stopPropagation();
    useExperience.getState().setHoveredRoom(id);
  };
  const onOut = (id: RoomId) => (e: ThreeEvent<PointerEvent>) => {
    if (e.pointerType !== "mouse") return;
    const s = useExperience.getState();
    if (s.hoveredRoomId === id) s.setHoveredRoom(null);
  };
  const onClick = (id: RoomId) => (e: ThreeEvent<MouseEvent>) => {
    if (!planLive()) return;
    e.stopPropagation();
    if (e.delta > 6) return; // that was an orbit drag, not a click
    tapRoom(id);
  };

  return (
    <group ref={root} name="plan_stage" position={[PLAN_ORIGIN.x, PLAN_ORIGIN.y, PLAN_ORIGIN.z + layout.offsetZ]}>
      {baked ? (
        <BakedPlan asset={baked} layout={layout} />
      ) : (
        <>
          {Object.values(meshes.byKey).map(({ mesh }) => (
            <primitive key={mesh.uuid} object={mesh} />
          ))}
          {Object.values(meshes.prims).map((mesh) => (
            <primitive key={mesh.uuid} object={mesh} />
          ))}
          <primitive object={meshes.contact.mesh} />
          {/* Cool light pool on the floor inside the glass wall. */}
          <mesh
            raycast={NO_RAYCAST}
            geometry={pool.geometry}
            material={pool.material}
            renderOrder={1}
            rotation-x={-Math.PI / 2}
            position={[0, FFL + 0.016, -0.8]}
            scale={[layout.W - 0.3, 1.6, 1]}
          />
        </>
      )}

      {/* The model stands on an invisible table: a soft contact shadow sinking into the ink stage.
          Rendered once per appearance (frames={1}), then it is a single textured plane. */}
      {shown && (
        <ContactShadows
          key={shownId.current ?? "none"}
          frames={1}
          resolution={1024}
          blur={3.2}
          opacity={0.6}
          color="#000000"
          far={5}
          scale={34}
          position={[0, TABLE_Y, -layout.offsetZ]} // model centre (x ±W/2, z −D … T)
        />
      )}
      {/* Daylight: just beyond the terrace balustrade (z = T), facing the interior. */}
      <mesh
        ref={daylightRef}
        raycast={NO_RAYCAST}
        geometry={daylight.geometry}
        material={daylight.material}
        renderOrder={0}
        position={[0, WALL_H / 2, layout.T + 0.9]}
        scale={[layout.W + 0.6, WALL_H, 1]} // the glass wall's own height: dusk seen through the panes
        rotation-y={Math.PI}
        visible={false}
      />

      {/* LAYER 2 — one clickable group per room. */}
      {layout.rooms.map((r) => (
        <group key={r.id} name={`room_${r.id}`} onPointerMove={onMove(r.id)} onPointerOut={onOut(r.id)} onClick={onClick(r.id)}>
          <mesh
            name={`room_${r.id}_hit`}
            material={hitMaterial}
            rotation-x={-Math.PI / 2}
            position={[(r.x0 + r.x1) / 2, 0.1, (r.z0 + r.z1) / 2]}
            scale={[r.x1 - r.x0, r.z1 - r.z0, 1]}
          >
            <planeGeometry args={[1, 1]} />
          </mesh>
        </group>
      ))}

      <mesh ref={highlight} raycast={NO_RAYCAST} rotation-x={-Math.PI / 2} renderOrder={5} visible={false} material={hl.material}>
        <planeGeometry args={[1, 1]} />
      </mesh>
    </group>
  );
}

function writeWall(w: WallInst, m: PlanMeshes): void {
  const { seg, h } = w;
  const y0 = seg.y0 ?? 0;
  const body = Math.max(h - y0, 0);
  _q.identity();
  _p.set(seg.cx, y0 + body / 2, seg.cz);
  _s.set(seg.alongX ? seg.length : seg.thickness, Math.max(body, 1e-4), seg.alongX ? seg.thickness : seg.length);
  m.byKey[w.body.key].mesh.setMatrixAt(w.body.index, _m.compose(_p, _q, _s));
  // Mullions span the glass body and drop with it in the cutaway.
  const nm = w.mullions.length;
  if (nm > 1) {
    const step = seg.length / (nm - 1);
    const up = body > 0.005;
    const half = seg.length / 2 - MULLION_W / 2;
    for (let j = 0; j < nm; j++) {
      const slot = w.mullions[j];
      if (!slot) continue;
      const off = THREE.MathUtils.clamp(-seg.length / 2 + j * step, -half, half);
      _p.set(seg.alongX ? seg.cx + off : seg.cx, y0 + body / 2, seg.alongX ? seg.cz : seg.cz + off);
      const depth = seg.thickness + 0.02;
      _s.set(up ? (seg.alongX ? MULLION_W : depth) : 0, up ? body : 0, up ? (seg.alongX ? depth : MULLION_W) : 0);
      m.byKey[slot.key].mesh.setMatrixAt(slot.index, _m.compose(_p, _q, _s));
    }
  }
  if (!w.cap) return;
  // A collapsed segment (header on its door head, glass on its sill) loses its cap.
  const capT = seg.kind === "wall" ? seg.thickness + 0.01 : 0.07;
  const visible = body > 0.005;
  _p.set(seg.cx, h + 0.015, seg.cz);
  _s.set(visible ? (seg.alongX ? seg.length : capT) : 0, visible ? 0.03 : 0, visible ? (seg.alongX ? capT : seg.length) : 0);
  m.byKey[w.cap.key].mesh.setMatrixAt(w.cap.index, _m.compose(_p, _q, _s));
}

function writeLayout(layout: PlanLayout, m: PlanMeshes, wallInst: WallInst[]): void {
  _q.identity();
  const count = Object.fromEntries((Object.keys(m.byKey) as MeshKey[]).map((k) => [k, 0])) as Record<MeshKey, number>;
  const put = (key: MeshKey, mat: Mat): Slot | null => {
    const sm = m.byKey[key];
    const index = count[key];
    if (index >= CAPACITY[key]) {
      console.warn(`[plan] ${key} capacity (${CAPACITY[key]}) exceeded — instance dropped`);
      return null;
    }
    count[key]++;
    sm.mesh.setMatrixAt(index, _m.compose(_p, _q, _s));
    if (sm.mesh.instanceColor) sm.mesh.setColorAt(index, _c.set(mat.color));
    sm.surf.setXYZW(index, mat.glow, mat.rough, mat.radius, mat.grunge);
    sm.uvRot.setX(index, mat.uvRot ?? 0);
    return { key, index };
  };

  let ci = 0;
  const foot = m.contact.foot;
  const contact = (x: number, z: number, w: number, d: number, falloff: number, strength: number) => {
    if (ci >= CONTACT_MAX) return;
    const hx = w / 2;
    const hz = d / 2;
    _p.set(x, CONTACT_Y, z);
    _s.set(2 * (hx + falloff), 2 * (hz + falloff), 1);
    m.contact.mesh.setMatrixAt(ci, _m.compose(_p, _qFlat, _s));
    foot.setXYZW(ci, hx, hz, falloff, strength);
    ci++;
  };

  // Floors + slab (planks run along each room's long axis)
  for (const f of layout.floors) {
    _p.set((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, (f.z0 + f.z1) / 2);
    _s.set(f.x1 - f.x0, f.y1 - f.y0, f.z1 - f.z0);
    const mat = FINISH_MAT[f.finish];
    put(mat.surface, { ...mat, uvRot: f.uvRot });
  }

  // Walls (plaster) / glass wall + balustrade; every cut wall and pane gets a cap.
  wallInst.length = 0;
  for (const seg of layout.walls) {
    const isWall = seg.kind === "wall";
    const mat = seg.kind === "rail" ? RAIL_GLASS_MAT : !isWall ? GLASS_MAT : seg.sill ? SILL_MAT : WALL_MAT;
    _p.set(0, 0, 0);
    _s.set(0, 0, 0);
    const body = put(isWall ? mat.surface : "glass", mat);
    if (!body) continue;
    const cap = seg.sill ? null : put(CAP_MAT.surface, CAP_MAT);
    // The glass wall gets white mullions every ~MULLION_SPACING m (end posts included).
    const mullions: Slot[] = [];
    if (seg.kind === "glass") {
      const bays = Math.max(1, Math.round(seg.length / MULLION_SPACING));
      for (let j = 0; j <= bays; j++) {
        const slot = put(MULLION_MAT.surface, MULLION_MAT);
        if (slot) mullions.push(slot);
      }
    }
    const inst: WallInst = { seg, h: seg.height, body, cap, mullions };
    wallInst.push(inst);
    writeWall(inst, m);
    // Wall feet sit in a soft band on both sides; the glass wall in a fainter one.
    if ((seg.y0 ?? 0) === 0 && seg.kind !== "rail") {
      const len = seg.length;
      const w = seg.alongX ? len : seg.thickness;
      const d = seg.alongX ? seg.thickness : len;
      if (isWall) contact(seg.cx, seg.cz, w, d, 0.32, 0.38);
      else contact(seg.cx, seg.cz, w, d, 0.14, 0.2);
    }
  }

  // Furniture boxes (shower screens go to the glass mesh)
  for (const b of layout.blocks) {
    _p.set(b.x, b.y + b.h / 2, b.z);
    _s.set(b.w, b.h, b.d);
    put(b.mat.glass ? "glass" : b.mat.surface, b.mat);
  }

  // One soft contact shadow per floor-standing piece, sized by its footprint and height.
  for (const f of layout.shadows) {
    const falloff = THREE.MathUtils.clamp(0.05 + 0.22 * f.h, 0.06, 0.3);
    const strength = THREE.MathUtils.clamp(0.35 + 0.25 * f.h, 0.35, 0.6);
    contact(f.x, f.z, f.w, f.d, falloff, strength);
  }

  // Round primitives
  const pc = Object.fromEntries((Object.keys(m.prims) as PrimKind[]).map((k) => [k, 0])) as Record<PrimKind, number>;
  for (const p of layout.prims) {
    const mesh = m.prims[p.kind];
    const i = pc[p.kind];
    if (i >= PRIM_CAPACITY[p.kind]) {
      console.warn(`[plan] ${p.kind} capacity (${PRIM_CAPACITY[p.kind]}) exceeded — primitive dropped`);
      continue;
    }
    pc[p.kind]++;
    _p.set(p.x, p.y, p.z);
    _s.set(p.sx, p.sy, p.sz);
    mesh.setMatrixAt(i, _m.compose(_p, p.axis === "x" ? _qAxisX : p.axis === "z" ? _qAxisZ : _qIdentity, _s));
    mesh.setColorAt(i, _c.set(p.color));
  }
  for (const k of Object.keys(m.prims) as PrimKind[]) {
    const mesh = m.prims[k];
    mesh.count = pc[k];
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  for (const k of Object.keys(m.byKey) as MeshKey[]) {
    const { mesh, surf, uvRot } = m.byKey[k];
    mesh.count = count[k];
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    surf.needsUpdate = true;
    uvRot.needsUpdate = true;
  }
  m.contact.mesh.count = ci;
  m.contact.mesh.instanceMatrix.needsUpdate = true;
  foot.needsUpdate = true;
}
