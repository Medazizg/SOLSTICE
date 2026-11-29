/**
 * Procedural tower — LAYER 1 (visual only, never interactive).
 * Every part is a unit cube scaled per instance, grouped by material into 5 InstancedMeshes:
 *   concrete · glass · interiors · metal (bronze + brass via instance colour)  →  4 draw calls.
 */
import * as THREE from "three";
import { FLOOR_COUNT, LINES, LIT_UNIT_IDS, unitId } from "@/data/units";
import {
  CROWN_H,
  FACES,
  FLOOR_H,
  HALF,
  LINE_INDEX,
  PODIUM_H,
  SLAB_T,
  TOWER_TOP,
  balconyDepth,
  floorBaseY,
} from "@/lib/layout";
import { NO_UNIT, patchXray, setUnitAttribute } from "@/lib/xray";

interface Part {
  pos: THREE.Vector3;
  size: THREE.Vector3; // in face-local space: x = along tangent, y = up, z = along normal
  rotY: number;
  floor: number;
  line: number;
  color?: THREE.Color;
}

const NO_RAYCAST = () => null; // visual layer: the raycaster must never test these.
const BRONZE = new THREE.Color("#2b2823");
const BRASS = new THREE.Color("#C9A227");

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

function makeInstanced(parts: Part[], material: THREE.Material, name: string, renderOrder: number) {
  // Each mesh owns its geometry because aUnit is a per-mesh instanced attribute.
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
  const unitData = new Float32Array(parts.length * 2);
  const hasColor = parts.some((p) => p.color);
  parts.forEach((p, i) => {
    _q.setFromAxisAngle(_up, p.rotY);
    _m.compose(p.pos, _q, p.size);
    mesh.setMatrixAt(i, _m);
    unitData[i * 2] = p.floor;
    unitData[i * 2 + 1] = p.line;
    if (hasColor) mesh.setColorAt(i, p.color ?? new THREE.Color(0x000000));
  });
  setUnitAttribute(geometry, unitData);
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere(); // instanced bounds → correct frustum culling for the whole tower
  mesh.name = name;
  mesh.renderOrder = renderOrder; // explicit order: transparent instanced meshes all share a centre
  mesh.raycast = NO_RAYCAST;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

/** Place a part on a face: `n` metres out along the normal, `t` along the tangent. */
function onFace(line: (typeof LINES)[number], n: number, t: number, y: number): THREE.Vector3 {
  const f = FACES[line];
  return new THREE.Vector3().addScaledVector(f.normal, n).addScaledVector(f.tangent, t).setY(y);
}

export interface TowerBuild {
  group: THREE.Group;
  /** Materials whose depthWrite should switch off while x-rayed. */
  solidMaterials: THREE.Material[];
  /** Slow per-instance flicker of a few lit windows (writes instance colours; ~2 KB upload). */
  flicker: (timeSeconds: number) => void;
  dispose: () => void;
}

interface Flicker {
  indices: number[]; // window back-plane + its ceiling cove strip
  base: THREE.Color[];
  phase: number;
  speed: number;
}

export function buildTower(): TowerBuild {
  const concrete: Part[] = [];
  const glass: Part[] = [];
  const interiors: Part[] = [];
  const metal: Part[] = [];
  const brass: Part[] = [];
  const flickers: Flicker[] = [];

  const rand = (() => {
    let s = 7;
    return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  })();

  const GLASS_H = FLOOR_H - SLAB_T;
  const MULLIONS = 9;

  // ── floor plates (incl. roof) ─────────────────────────────────────────
  for (let f = 1; f <= FLOOR_COUNT + 1; f++) {
    const y = floorBaseY(f) + SLAB_T / 2;
    concrete.push({ pos: new THREE.Vector3(0, y, 0), size: new THREE.Vector3(HALF * 2, SLAB_T, HALF * 2), rotY: 0, floor: f, line: -1 });
  }

  // ── per unit: balcony slab, glass, interior, mullions, rail ──────────
  for (let f = 1; f <= FLOOR_COUNT; f++) {
    const base = floorBaseY(f);
    for (const line of LINES) {
      const li = LINE_INDEX[line];
      const face = FACES[line];
      const d = balconyDepth(f, li);
      const id = unitId(f, line);

      // Balcony slab — slightly thinner nose reads lighter, like a cantilever.
      concrete.push({ pos: onFace(line, HALF + d / 2, 0, base + SLAB_T * 0.6), size: new THREE.Vector3(HALF * 2, SLAB_T * 0.8, d), rotY: face.rotY, floor: f, line: li });

      // Curtain wall glass (set 0.15 m behind the slab edge).
      glass.push({ pos: onFace(line, HALF - 0.15, 0, base + SLAB_T + GLASS_H / 2), size: new THREE.Vector3(HALF * 2 - 0.9, GLASS_H, 0.06), rotY: face.rotY, floor: f, line: li });

      // Interior back-plane 3 m deep: parallax behind mullions sells real room depth.
      // ~18% of units are lit (LIT_UNIT_IDS): #FFC98A at a randomised HDR intensity.
      const lit = LIT_UNIT_IDS.has(id);
      const color = lit
        ? new THREE.Color("#FFC98A").multiplyScalar(1.3 + rand() * 1.4)
        : new THREE.Color("#141922").lerp(new THREE.Color("#222a35"), rand());
      const windowIndex = interiors.length;
      interiors.push({ pos: onFace(line, HALF - 3.2, 0, base + SLAB_T + GLASS_H / 2), size: new THREE.Vector3(HALF * 2 - 1.2, GLASS_H, 0.05), rotY: face.rotY, floor: f, line: li, color });
      // Lit ceiling strip — the warm "cove" line seen from outside.
      if (lit) {
        const strip = color.clone().multiplyScalar(0.6);
        const stripIndex = interiors.length;
        interiors.push({ pos: onFace(line, HALF - 1.6, 0, base + FLOOR_H - 0.06), size: new THREE.Vector3(HALF * 2 - 1.4, 0.04, 3), rotY: face.rotY, floor: f, line: li, color: strip });
        // A few lit units breathe very slowly (10–25 s cycles) — a lamp dimmed, a TV in a dark room.
        if (rand() < 0.22) {
          flickers.push({ indices: [windowIndex, stripIndex], base: [color.clone(), strip.clone()], phase: rand() * Math.PI * 2, speed: 0.25 + rand() * 0.35 });
        }
      }

      // Mullions.
      for (let k = 0; k <= MULLIONS; k++) {
        const t = -HALF + 0.45 + (k / MULLIONS) * (HALF * 2 - 0.9);
        metal.push({ pos: onFace(line, HALF - 0.08, t, base + SLAB_T + GLASS_H / 2), size: new THREE.Vector3(0.07, GLASS_H, 0.22), rotY: face.rotY, floor: f, line: li });
      }

      // Balcony rail: glass panel + slim top bar.
      glass.push({ pos: onFace(line, HALF + d - 0.08, 0, base + SLAB_T + 0.52), size: new THREE.Vector3(HALF * 2 - 0.2, 1.0, 0.025), rotY: face.rotY, floor: f, line: li });
      metal.push({ pos: onFace(line, HALF + d - 0.08, 0, base + SLAB_T + 1.05), size: new THREE.Vector3(HALF * 2 - 0.2, 0.05, 0.07), rotY: face.rotY, floor: f, line: li });
    }
  }

  // ── corner columns (structure, never x-ray-selected) ───────────────
  const colH = TOWER_TOP - PODIUM_H;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    concrete.push({ pos: new THREE.Vector3(sx * (HALF - 0.4), PODIUM_H + colH / 2, sz * (HALF - 0.4)), size: new THREE.Vector3(1.1, colH, 1.1), rotY: 0, floor: NO_UNIT, line: -1 });
  }

  // ── podium: stone cap over a glowing double-height lobby ────────────
  const PW = HALF + 8;
  concrete.push({ pos: new THREE.Vector3(0, PODIUM_H - 1.6, 0), size: new THREE.Vector3(PW * 2, 3.2, PW * 2), rotY: 0, floor: NO_UNIT, line: -1 });
  concrete.push({ pos: new THREE.Vector3(0, -0.35, 0), size: new THREE.Vector3(PW * 2 + 12, 0.7, PW * 2 + 12), rotY: 0, floor: NO_UNIT, line: -1 }); // plaza deck
  for (const line of LINES) {
    const face = FACES[line];
    interiors.push({ pos: onFace(line, PW - 1.2, 0, 2.95), size: new THREE.Vector3(PW * 2 - 3, 5.9, 0.05), rotY: face.rotY, floor: NO_UNIT, line: -1, color: new THREE.Color("#FFC98A").multiplyScalar(1.15) });
    glass.push({ pos: onFace(line, PW - 0.6, 0, 2.95), size: new THREE.Vector3(PW * 2 - 1.5, 5.9, 0.05), rotY: face.rotY, floor: NO_UNIT, line: -1 });
    for (let k = 0; k <= 12; k++) {
      const t = -PW + 1 + (k / 12) * (PW * 2 - 2);
      metal.push({ pos: onFace(line, PW - 0.5, t, 2.95), size: new THREE.Vector3(0.12, 5.9, 0.3), rotY: face.rotY, floor: NO_UNIT, line: -1 });
    }
  }

  // ── brass crown: open fins + halo ring, catches the sunset ──────────
  const FINS = 11;
  for (const line of LINES) {
    const face = FACES[line];
    for (let k = 0; k < FINS; k++) {
      const t = -HALF + 0.6 + (k / (FINS - 1)) * (HALF * 2 - 1.2);
      const h = CROWN_H * (0.55 + 0.45 * Math.cos(((k / (FINS - 1)) * 2 - 1) * 1.2)); // arched profile
      brass.push({ pos: onFace(line, HALF + 0.3, t, TOWER_TOP + SLAB_T + h / 2), size: new THREE.Vector3(0.22, h, 0.9), rotY: face.rotY, floor: NO_UNIT, line: -1, color: BRASS });
    }
    brass.push({ pos: onFace(line, HALF + 0.3, 0, TOWER_TOP + SLAB_T + 0.15), size: new THREE.Vector3(HALF * 2 + 0.8, 0.3, 1.1), rotY: face.rotY, floor: NO_UNIT, line: -1, color: BRASS });
  }

  // ── materials ──────────────────────────────────────────────────────
  const concreteMat = patchXray(new THREE.MeshStandardMaterial({ color: "#d8d2c6", roughness: 0.82, metalness: 0 }), { ceiling: true });
  const glassMat = patchXray(
    new THREE.MeshStandardMaterial({ color: "#6a8fae", roughness: 0.05, metalness: 0.9, opacity: 0.4, envMapIntensity: 1.15, depthWrite: false }),
  );
  // toneMapped:false + HDR instance colours (>1) → only lit windows cross the Bloom threshold.
  const interiorMat = patchXray(new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false }), { glow: true });
  // Mullions, rails and the brass crown share ONE material: colour comes per instance.
  const metalMat = patchXray(new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.33, metalness: 0.92, envMapIntensity: 1.25 }));
  for (const p of metal) p.color ??= BRONZE;

  const group = new THREE.Group();
  group.name = "tower_visual";
  const meshes = [
    makeInstanced(interiors, interiorMat, "tower_interiors", 1),
    makeInstanced(concrete, concreteMat, "tower_concrete", 2),
    makeInstanced([...metal, ...brass], metalMat, "tower_metal", 3),
    makeInstanced(glass, glassMat, "tower_glass", 4),
  ];
  group.add(...meshes);

  const interiorMesh = meshes[0]!;
  const _c = new THREE.Color();
  const flicker = (t: number) => {
    const colors = interiorMesh.instanceColor;
    if (!colors || flickers.length === 0) return;
    for (const fl of flickers) {
      const a = 0.5 + 0.5 * Math.sin(t * fl.speed + fl.phase);
      const b = 0.5 + 0.5 * Math.sin(t * fl.speed * 0.37 + fl.phase * 2.3);
      const k = 1 - 0.45 * a * b; // mostly steady, now and then a slow dip to ~55%
      fl.indices.forEach((idx, j) => interiorMesh.setColorAt(idx, _c.copy(fl.base[j]!).multiplyScalar(k)));
    }
    colors.needsUpdate = true;
  };

  return {
    group,
    solidMaterials: [concreteMat, interiorMat, metalMat],
    flicker,
    dispose: () => {
      for (const m of meshes) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
        m.dispose();
      }
    },
  };
}
