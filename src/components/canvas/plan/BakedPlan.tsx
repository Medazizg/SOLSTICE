"use client";

/**
 * Baked dollhouse (USE_BAKED + a registered bake). Loads the GLB re-exported from Blender, swaps
 * every material whose base colour sits on UVMap_Bake for a <BakedMaterial> (unlit), keeps glass
 * real-time (a bake can't reflect), and keeps the dollhouse cutaway alive: each `cut_*` / `glass_*`
 * object is matched to its wall segment by position and squashed onto its base, exactly like the
 * real-time walls. See README.md → "Baked lighting".
 */
import { useFrame, useThree } from "@react-three/fiber";
import * as easing from "maath/easing";
import { use, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type BakedPlanAsset, toBakedMaterial } from "@/lib/baked";
import { DEBUG } from "@/lib/debug";
import { loadGLTF } from "@/lib/glb/loaders";
import { isReducedMotion } from "@/lib/motion";
import { type PlanLayout, type WallSeg, cutTarget } from "@/lib/plan";
import { cameraDirXZ } from "@/lib/planOrbit";
import { useExperience } from "@/store/experience";

const NO_RAYCAST = () => null;
const CUT_RE = /^(cut|glass)/i;

const glassMaterial = new THREE.MeshStandardMaterial({
  name: "glass_realtime",
  color: "#7FA8C9",
  roughness: 0.05,
  metalness: 0.6,
  transparent: true,
  opacity: 0.22,
  depthWrite: false,
  envMapIntensity: 1.2,
});

const cache = new Map<string, Promise<THREE.Group>>();

function toFloat(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const out = new Float32Array(attr.count * attr.itemSize);
  for (let i = 0; i < attr.count; i++) for (let c = 0; c < attr.itemSize; c++) out[i * attr.itemSize + c] = attr.getComponent(i, c);
  return new THREE.BufferAttribute(out, attr.itemSize);
}

/**
 * The object name that matters is the glTF NODE's (Blender object name). A multi-material node
 * loads as a Group whose child meshes are named after the mesh data (`mesh_0`, `Cube.001`…), so
 * look for a cut_/glass_ name on the mesh or any ancestor below the scene root.
 */
function objectName(o: THREE.Object3D, root: THREE.Object3D): string {
  for (let n: THREE.Object3D | null = o; n && n !== root; n = n.parent) if (CUT_RE.test(n.name)) return n.name;
  return o.name;
}

/** Flatten the glTF into plan-space meshes (transforms baked into geometry) with swapped materials. */
function load(url: string, gl: THREE.WebGLRenderer): Promise<THREE.Group> {
  let p = cache.get(url);
  if (!p) {
    p = loadGLTF(url, gl).then((gltf) => {
      const group = new THREE.Group();
      group.name = "plan_baked";
      gltf.scene.updateMatrixWorld(true);
      const swapped = new Map<THREE.Material, THREE.Material>();
      const swap = (m: THREE.Material) => {
        let out = swapped.get(m);
        if (!out) {
          out = m.name.toLowerCase().startsWith("glass") ? glassMaterial : (toBakedMaterial(m) ?? m);
          swapped.set(m, out);
        }
        return out;
      };
      // Merge per (object, material): all static baked geometry becomes ONE draw however the GLB
      // was split, and each movable cut_/glass_ object becomes one draw per material, kept apart
      // so the cutaway can squash it on its own.
      const buckets = new Map<string, { name: string; material: THREE.Material; geos: THREE.BufferGeometry[] }>();
      gltf.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const geometry = src.geometry.clone().applyMatrix4(src.matrixWorld);
        const name = objectName(src, gltf.scene);
        const movable = CUT_RE.test(name);
        if (Array.isArray(src.material)) {
          const mesh = new THREE.Mesh(geometry, src.material.map(swap));
          mesh.name = name;
          mesh.raycast = NO_RAYCAST;
          group.add(mesh);
          return;
        }
        const material = swap(src.material);
        const baked = (material as THREE.MeshBasicMaterial).isMeshBasicMaterial && !!geometry.getAttribute("uv1");
        // An unlit bake only reads position + uv1. Everything is re-typed as plain Float32 so
        // quantized / normalized / interleaved accessors can all merge.
        for (const attr of Object.keys(geometry.attributes)) {
          if (baked && attr !== "position" && attr !== "uv1") geometry.deleteAttribute(attr);
          else geometry.setAttribute(attr, toFloat(geometry.getAttribute(attr)));
        }
        if (!geometry.index) geometry.setIndex([...Array(geometry.getAttribute("position").count).keys()]);
        const key = `${movable ? name : "static"}|${material.uuid}`;
        const b = buckets.get(key) ?? { name: movable ? name : `plan_static_${material.name}`, material, geos: [] };
        b.geos.push(geometry);
        buckets.set(key, b);
      });
      for (const { name, material, geos } of buckets.values()) {
        const merged = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
        // Attributes that still don't line up → keep the pieces as separate meshes.
        for (const g of merged ? [merged] : geos) {
          const mesh = new THREE.Mesh(g, material);
          mesh.name = name;
          mesh.raycast = NO_RAYCAST;
          if (material === glassMaterial) mesh.renderOrder = 2;
          group.add(mesh);
        }
        if (merged && merged !== geos[0]) for (const g of geos) g.dispose();
      }
      if (DEBUG) console.info(`[plan] baked ${url}: ${group.children.length} draws (${[...buckets.keys()].filter((k) => k.startsWith("static")).length} static)`);
      for (const m of new Set(swapped.values())) {
        const map = (m as THREE.MeshBasicMaterial).map;
        if (map) gl.initTexture(map); // upload under the loader, never on a visible frame
      }
      return group;
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

interface Cut {
  mesh: THREE.Mesh;
  seg: WallSeg;
  h: number;
}

const _box = new THREE.Box3();
const _c = new THREE.Vector3();
const _dir = new THREE.Vector2();

/** Pair every cut_/glass_ object with the exterior segment whose centre it sits on. */
function matchCuts(group: THREE.Group, layout: PlanLayout): Cut[] {
  const movable = layout.walls.filter((w) => w.nx !== 0 || w.nz !== 0);
  const cuts: Cut[] = [];
  for (const child of group.children) {
    const mesh = child as THREE.Mesh;
    if (!CUT_RE.test(mesh.name)) continue;
    _box.setFromObject(mesh).getCenter(_c);
    let best: WallSeg | null = null;
    let bestD = 0.35; // metres: anything further is not this segment
    for (const seg of movable) {
      const d = Math.hypot(seg.cx - _c.x, seg.cz - _c.z);
      if (d < bestD) {
        bestD = d;
        best = seg;
      }
    }
    if (best) cuts.push({ mesh, seg: best, h: best.height });
  }
  return cuts;
}

export function BakedPlan({ asset, layout }: { asset: BakedPlanAsset; layout: PlanLayout }) {
  const gl = useThree((s) => s.gl);
  const group = use(load(asset.glb, gl));
  const cuts = useMemo(() => matchCuts(group, layout), [group, layout]);

  useFrame((_, delta) => {
    const s = useExperience.getState();
    if (s.viewScene !== "plan" && s.loaderDone) return;
    const reduced = isReducedMotion();
    cameraDirXZ(_dir);
    for (const c of cuts) {
      const target = cutTarget(c.seg, _dir);
      if (target === null || Math.abs(c.h - target) < 1e-3) continue;
      easing.damp(c, "h", target, reduced ? 0.001 : 0.35, delta);
      // Squash onto the segment's base: y' = y0 + (y − y0)·k
      const y0 = c.seg.y0 ?? 0;
      const k = Math.max((c.h - y0) / Math.max(c.seg.height - y0, 1e-4), 1e-4);
      c.mesh.scale.y = k;
      c.mesh.position.y = y0 * (1 - k);
    }
  });

  return <primitive object={group} />;
}
