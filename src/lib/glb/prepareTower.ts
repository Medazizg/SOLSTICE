/**
 * Turns an artist's GLB (typically hundreds of meshes = hundreds of draw calls) into the
 * experience's LAYER 1: ONE draw call per material.
 *
 *  1. Every mesh primitive (incl. multi-material groups and EXT_mesh_gpu_instancing instances)
 *     is baked to world space with float attributes (dequantizing Meshopt/Draco output).
 *  2. Each vertex gets `aUnit = (floor, line)` from its nearest ancestor named `unit_L19_A`
 *     (Blender's `.001` suffixes are fine) → the shared x-ray shader works unchanged.
 *  3. Geometry is merged per material. Visual meshes never raycast.
 *  4. Unit frames (hit plane, facade camera, hover card) are measured from each unit node's
 *     bounds; the outward face is the bounds' dominant offset from the tower axis.
 *
 * Model contract: glTF Y-up, metres, origin at the tower's base centre, unit nodes named
 * `unit_L{floor:2}_{A|B|C|D}`. Everything else is structure.
 *
 * Baked lighting (USE_BAKED): a material whose base-colour texture sits on UV channel 1
 * (Blender "UVMap_Bake", README → Baked lighting) becomes an unlit <BakedMaterial>; the second UV
 * set is carried through the merge. Bevels for a GLB tower are modelled in Blender (Bevel
 * modifier, 2–3 mm, "Harden Normals") — the instanced-bevel shader is only used by the plan.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type Line, parseUnitId } from "@/data/units";
import { USE_BAKED, toBakedMaterial } from "@/lib/baked";
import { LINE_INDEX, type UnitFrame } from "@/lib/layout";
import { NO_UNIT, patchXray } from "@/lib/xray";

const UNIT_RE = /^unit_L(\d{2})_([ABCD])(?![0-9A-Za-z])/;
const UP = new THREE.Vector3(0, 1, 0);

export interface TowerStats {
  sourceMeshes: number;
  sourcePrimitives: number;
  drawCalls: number;
  triangles: number;
  vertices: number;
  units: number;
  materials: string[];
}

export interface PreparedTower {
  group: THREE.Group;
  solidMaterials: THREE.Material[];
  frames: Map<string, UnitFrame>;
  top: number;
  stats: TowerStats;
  dispose: () => void;
}

/** Copy one attribute into a plain Float32 one (handles normalized ints + interleaved). */
function toFloat(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const n = attr.count;
  const size = attr.itemSize;
  const out = new Float32Array(n * size);
  for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) out[i * size + c] = attr.getComponent(i, c);
  return new THREE.BufferAttribute(out, size);
}

function normalise(
  src: THREE.BufferGeometry,
  group: { start: number; count: number } | null,
  matrix: THREE.Matrix4,
  unit: [number, number],
  withColor: boolean,
  withUv1: boolean,
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = src.getAttribute("position");
  if (!pos) return g;
  g.setAttribute("position", toFloat(pos));
  const nrm = src.getAttribute("normal");
  if (nrm) g.setAttribute("normal", toFloat(nrm));
  const uv = src.getAttribute("uv");
  g.setAttribute("uv", uv ? toFloat(uv) : new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  if (withUv1) {
    const uv1 = src.getAttribute("uv1");
    g.setAttribute("uv1", uv1 ? toFloat(uv1) : new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  if (withColor) {
    const col = src.getAttribute("color");
    g.setAttribute("color", col ? toFloat(col) : new THREE.BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3));
    if (g.getAttribute("color").itemSize === 4) {
      // RGBA → RGB so every geometry in the bucket matches.
      const c4 = g.getAttribute("color");
      const c3 = new Float32Array(c4.count * 3);
      for (let i = 0; i < c4.count; i++) {
        c3[i * 3] = c4.getX(i);
        c3[i * 3 + 1] = c4.getY(i);
        c3[i * 3 + 2] = c4.getZ(i);
      }
      g.setAttribute("color", new THREE.BufferAttribute(c3, 3));
    }
  }
  // Always indexed, so every geometry in a bucket can be merged together.
  const idx = src.getIndex();
  let indices: ArrayLike<number>;
  if (idx) indices = group ? Array.from(idx.array).slice(group.start, group.start + group.count) : idx.array;
  else {
    const start = group?.start ?? 0;
    const count = group ? Math.min(group.count, pos.count - start) : pos.count;
    indices = Array.from({ length: count }, (_, i) => start + i);
  }
  g.setIndex(Array.from(indices));
  if (!nrm) g.computeVertexNormals();
  g.applyMatrix4(matrix);
  // Mirrored transforms (negative scale) flip the winding — restore it so faces stay outward.
  if (matrix.determinant() < 0) {
    const ia = g.getIndex()!.array as Uint32Array | Uint16Array | number[];
    for (let i = 0; i < ia.length; i += 3) {
      const t = ia[i + 1]!;
      ia[i + 1] = ia[i + 2]!;
      ia[i + 2] = t;
    }
  }
  const a = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    a[i * 2] = unit[0];
    a[i * 2 + 1] = unit[1];
  }
  g.setAttribute("aUnit", new THREE.BufferAttribute(a, 2));
  return g;
}

export function prepareTower(root: THREE.Object3D): PreparedTower {
  root.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const unitBoxes = new Map<string, THREE.Box3>();
  const modelBox = new THREE.Box3();
  const box = new THREE.Box3();
  const m = new THREE.Matrix4();
  const im = new THREE.Matrix4();
  let sourceMeshes = 0;
  // Baked mode: one unlit replacement per source material (shared across every mesh using it).
  const bakedSwap = new Map<THREE.Material, THREE.Material>();
  const resolveMaterial = (m: THREE.Material): THREE.Material => {
    if (!USE_BAKED) return m;
    let out = bakedSwap.get(m);
    if (!out) {
      out = toBakedMaterial(m) ?? m;
      bakedSwap.set(m, out);
    }
    return out;
  };
  let sourcePrimitives = 0;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    sourceMeshes++;

    let unitId: string | null = null;
    for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
      const hit = UNIT_RE.exec(o.name);
      if (hit) {
        unitId = `unit_L${hit[1]}_${hit[2]}`;
        break;
      }
    }
    const parsed = unitId ? parseUnitId(unitId) : null;
    const unit: [number, number] = parsed ? [parsed.floor, LINE_INDEX[parsed.line as Line]] : [NO_UNIT, -1];

    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = Array.isArray(mesh.material) && mesh.geometry.groups.length ? mesh.geometry.groups : [null];
    const inst = (mesh as unknown as THREE.InstancedMesh).isInstancedMesh ? (mesh as unknown as THREE.InstancedMesh) : null;
    const matrices = inst ? inst.count : 1;

    for (let k = 0; k < matrices; k++) {
      if (inst) {
        inst.getMatrixAt(k, im);
        m.multiplyMatrices(mesh.matrixWorld, im);
      } else m.copy(mesh.matrixWorld);
      for (const grp of groups) {
        const source = materials[grp?.materialIndex ?? 0];
        if (!source) continue;
        const mat = resolveMaterial(source);
        const withColor = !!(mat as THREE.MeshStandardMaterial).vertexColors;
        const withUv1 = ((mat as THREE.MeshBasicMaterial).map?.channel ?? 0) >= 1;
        const geo = normalise(mesh.geometry, grp, m, unit, withColor, withUv1);
        if (!geo.getAttribute("position")) continue;
        sourcePrimitives++;
        geo.computeBoundingBox();
        box.copy(geo.boundingBox!);
        modelBox.union(box);
        if (unitId) {
          const ub = unitBoxes.get(unitId) ?? new THREE.Box3();
          unitBoxes.set(unitId, ub.union(box));
        }
        const list = buckets.get(mat) ?? [];
        list.push(geo);
        buckets.set(mat, list);
      }
    }
  });

  // ── merge per material ───────────────────────────────────────────
  const group = new THREE.Group();
  group.name = "tower_visual_glb";
  const solidMaterials: THREE.Material[] = [];
  let triangles = 0;
  let vertices = 0;
  const NO_RAYCAST = () => null;
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    const wasTransparent = mat.transparent;
    patchXray(mat);
    if (!wasTransparent) solidMaterials.push(mat);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = `glb_${mat.name || mat.uuid.slice(0, 8)}`;
    mesh.raycast = NO_RAYCAST; // LAYER 1 never raycasts
    mesh.renderOrder = wasTransparent ? 4 : 2;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    triangles += (merged.getIndex()?.count ?? 0) / 3;
    vertices += merged.getAttribute("position").count;
  }

  // ── unit frames from the model's own bounds ──────────────────────
  const axis = modelBox.getCenter(new THREE.Vector3());
  const frames = new Map<string, UnitFrame>();
  const c = new THREE.Vector3();
  const size = new THREE.Vector3();
  for (const [id, ub] of unitBoxes) {
    const p = parseUnitId(id);
    if (!p) continue;
    ub.getCenter(c);
    ub.getSize(size);
    const dx = c.x - axis.x;
    const dz = c.z - axis.z;
    const normal = Math.abs(dx) > Math.abs(dz) ? new THREE.Vector3(Math.sign(dx) || 1, 0, 0) : new THREE.Vector3(0, 0, Math.sign(dz) || 1);
    const tangent = new THREE.Vector3().crossVectors(UP, normal);
    const alongNormal = normal.x !== 0 ? size.x : size.z;
    frames.set(id, {
      floor: p.floor,
      line: p.line,
      lineIdx: LINE_INDEX[p.line],
      center: c.clone().addScaledVector(normal, alongNormal / 2 + 0.05),
      normal,
      tangent,
      rotY: Math.atan2(normal.x, normal.z),
      width: normal.x !== 0 ? size.z : size.x,
      height: Math.max(size.y, 0.5),
      depth: 0,
    });
  }

  return {
    group,
    solidMaterials,
    frames,
    top: modelBox.max.y,
    stats: {
      sourceMeshes,
      sourcePrimitives,
      drawCalls: group.children.length,
      triangles: Math.round(triangles),
      vertices,
      units: frames.size,
      materials: [...buckets.keys()].map((mm) => mm.name || mm.type),
    },
    dispose: () => {
      for (const child of group.children) {
        const mesh = child as THREE.Mesh;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    },
  };
}
