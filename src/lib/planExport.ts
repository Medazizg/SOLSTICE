/**
 * Plan → GLB for the Blender bake (debug only). In the browser console, with the plan for the unit
 * you want to bake on screen:
 *
 *     await __exportPlanGLB()        → downloads plan_unit_L19_A.glb
 *
 * The export is bake-ready:
 *   · real bevelled geometry (RoundedBoxGeometry, the same per-instance radii as the shader)
 *   · box-mapped UVs on UVMap (TEXCOORD_0), at real-world texture scale
 *   · one named material per surface × tint, with albedo / normal / roughness / AO (tint baked into
 *     the albedo for the detail sets) and emission on the lamp shades
 *   · objects: `plan_static` (everything that never moves) · `cut_wall_N` (exterior walls/headers
 *     that drop in the dollhouse cutaway) · `glass_N` (panes + rails: excluded from the bake)
 *   · one render camera per room, `cam_<roomId>`, on the exact pose the fly-in lands on, with its
 *     view type / FOV / output size as custom properties (README → "Room views")
 * Coordinates are plan-local metres (Y up), i.e. exactly what <BakedPlan> expects back.
 */
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RENDER_SIZE, roomViewFor } from "@/data/roomViews";
import { DEBUG } from "./debug";
import { CAP_MAT, CUT_H, FINISH_MAT, type Mat, PLAN_ORIGIN, type PlanLayout, type Prim, type RoomPose, SILL_MAT, WALL_MAT, type WallSeg, roomPose } from "./plan";
import { SURFACE_DEF, makePlankTexture } from "./planMaterials";

type Tex = Record<string, THREE.Texture>;

/** Box of real size with its bevel, translated to (x, y, z), with box-mapped UVs (shader rule). */
function boxGeometry(x: number, y: number, z: number, w: number, h: number, d: number, radius: number, tile: number): THREE.BufferGeometry {
  const r = Math.max(1e-4, Math.min(radius, w / 2, h / 2, d / 2));
  const g = new RoundedBoxGeometry(Math.max(w, 1e-4), Math.max(h, 1e-4), Math.max(d, 1e-4), 2, r);
  g.translate(x, y, z);
  const pos = g.getAttribute("position");
  const perFace = pos.count / 6;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const axis = Math.floor(Math.floor(i / perFace) / 2);
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const [u, v] = axis === 0 ? [pz, py] : axis === 1 ? [px, pz] : [px, py];
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

const toSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** Detail albedo (linear, mean 0.5) × tint × 2 → an ordinary sRGB albedo Blender understands. */
function tintedAlbedo(detail: THREE.Texture, tint: THREE.Color): THREE.CanvasTexture {
  const img = detail.image as CanvasImageSource & { width: number; height: number };
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const k = (2 * px[i]!) / 255;
    px[i] = Math.round(Math.min(1, toSrgb(tint.r * k)) * 255);
    px[i + 1] = Math.round(Math.min(1, toSrgb(tint.g * k)) * 255);
    px[i + 2] = Math.round(Math.min(1, toSrgb(tint.b * k)) * 255);
  }
  ctx.putImageData(data, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

class MaterialBank {
  private cache = new Map<string, THREE.MeshStandardMaterial>();
  constructor(private tex: Tex) {}

  get(mat: Mat): THREE.MeshStandardMaterial {
    const key = `${mat.surface}|${mat.color}|${mat.rough}|${mat.glow > 1 ? mat.glow : 0}`;
    let m = this.cache.get(key);
    if (m) return m;
    const def = SURFACE_DEF[mat.surface];
    const arm = this.tex[`${mat.surface}_arm`] ?? null;
    const tint = new THREE.Color(mat.color);
    m = new THREE.MeshStandardMaterial({
      name: `${mat.surface}_${mat.color.replace("#", "")}${mat.rough !== 1 ? `_r${Math.round(mat.rough * 100)}` : ""}`,
      roughness: Math.min(1, mat.rough),
      metalness: def.metalness,
      roughnessMap: arm,
      metalnessMap: def.metalness > 0 ? arm : null,
      aoMap: def.aoIntensity > 0 ? arm : null,
      normalMap: this.tex[`${mat.surface}_normal`] ?? null,
    });
    if (def.albedo === "plank") {
      m.map = makePlankTexture(8);
      m.color.copy(tint);
    } else if (def.albedo === "true") {
      m.map = this.tex[`${mat.surface}_albedo`] ?? null;
      m.color.copy(tint);
    } else if (def.albedo === "detail") {
      const detail = this.tex[`${mat.surface}_albedo`];
      if (detail) m.map = tintedAlbedo(detail, tint);
      else m.color.copy(tint);
    } else if (def.color) m.color.set(def.color);
    // Only real light sources emit in the bake (the walls' real-time lift is not exported).
    if (mat.glow > 1) {
      m.emissive.copy(tint);
      m.emissiveIntensity = mat.glow;
    }
    this.cache.set(key, m);
    return m;
  }
}

const GLASS = new THREE.MeshStandardMaterial({ name: "glass", color: "#7FA8C9", roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.22 });

/** Accumulates geometry per material, then becomes one multi-material mesh. */
class MeshBuilder {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  constructor(readonly name: string) {}
  add(material: THREE.Material, g: THREE.BufferGeometry) {
    const list = this.parts.get(material) ?? [];
    list.push(g);
    this.parts.set(material, list);
  }
  build(): THREE.Mesh | null {
    const mats: THREE.Material[] = [];
    const geos: THREE.BufferGeometry[] = [];
    for (const [m, list] of this.parts) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      mats.push(m);
      geos.push(merged);
    }
    if (!geos.length) return null;
    const g = mergeGeometries(geos, true);
    if (!g) return null;
    const mesh = new THREE.Mesh(g, mats);
    mesh.name = this.name;
    return mesh;
  }
}

function segBox(seg: WallSeg, mat: Mat, top = seg.height): THREE.BufferGeometry {
  const y0 = seg.y0 ?? 0;
  const tile = SURFACE_DEF[mat.surface].tile;
  return boxGeometry(seg.cx, (y0 + top) / 2, seg.cz, seg.alongX ? seg.length : seg.thickness, top - y0, seg.alongX ? seg.thickness : seg.length, mat.radius, tile);
}

function segCap(seg: WallSeg): THREE.BufferGeometry {
  const capT = seg.kind === "wall" ? seg.thickness + 0.01 : 0.07;
  return boxGeometry(seg.cx, seg.height + 0.015, seg.cz, seg.alongX ? seg.length : capT, 0.03, seg.alongX ? capT : seg.length, CAP_MAT.radius, SURFACE_DEF.plaster.tile);
}

export function buildPlanExportScene(layout: PlanLayout, tex: Tex): THREE.Group {
  const bank = new MaterialBank(tex);
  const root = new THREE.Group();
  root.name = `plan_${layout.unitId}`;
  const stat = new MeshBuilder("plan_static");
  const boxOf = (x: number, y: number, z: number, w: number, h: number, d: number, mat: Mat) =>
    boxGeometry(x, y, z, w, h, d, mat.radius, SURFACE_DEF[mat.surface].tile);

  for (const f of layout.floors) {
    const mat = FINISH_MAT[f.finish];
    stat.add(bank.get(mat), boxOf((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, (f.z0 + f.z1) / 2, f.x1 - f.x0, f.y1 - f.y0, f.z1 - f.z0, mat));
  }

  let cutN = 0;
  let glassN = 0;
  for (const seg of layout.walls) {
    const y0 = seg.y0 ?? 0;
    const moves = (seg.nx !== 0 || seg.nz !== 0) && Math.max(CUT_H, y0) < seg.height - 1e-3;
    if (seg.kind !== "wall") {
      const b = new MeshBuilder(`glass_${seg.kind}_${glassN++}`);
      b.add(GLASS, segBox(seg, WALL_MAT));
      b.add(bank.get(CAP_MAT), segCap(seg));
      const mesh = b.build();
      if (mesh) root.add(mesh);
      continue;
    }
    const mat = seg.sill ? SILL_MAT : WALL_MAT;
    const target = moves ? new MeshBuilder(`cut_wall_${cutN++}`) : stat;
    target.add(bank.get(mat), segBox(seg, mat));
    if (!seg.sill) target.add(bank.get(CAP_MAT), segCap(seg));
    if (target !== stat) {
      const mesh = target.build();
      if (mesh) root.add(mesh);
    }
  }

  for (const b of layout.blocks) stat.add(b.mat.glass ? GLASS : bank.get(b.mat), boxOf(b.x, b.y + b.h / 2, b.z, b.w, b.h, b.d, b.mat));
  for (const p of layout.prims) stat.add(primMaterial(p), primGeometry(p));

  const s = stat.build();
  if (s) root.add(s);
  for (const cam of roomCameras(layout)) root.add(cam);
  return root;
}

// Round primitives: plain geometry + one material per kind × colour (lamp shades emit).
const primMats = new Map<string, THREE.MeshStandardMaterial>();
function primMaterial(p: Prim): THREE.MeshStandardMaterial {
  const key = `${p.kind}|${p.color}`;
  let m = primMats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      name: `prim_${p.kind}_${p.color.replace("#", "")}`,
      color: p.color,
      roughness: p.kind === "metal" ? 0.35 : 0.85,
      metalness: p.kind === "metal" ? 0.6 : 0,
      flatShading: p.kind === "leaf",
    });
    if (p.kind === "shade") {
      m.emissive.set("#FFD9A8");
      m.emissiveIntensity = 0.6;
    }
    primMats.set(key, m);
  }
  return m;
}
function primGeometry(p: Prim): THREE.BufferGeometry {
  const g =
    p.kind === "leaf"
      ? new THREE.IcosahedronGeometry(1, 1)
      : p.kind === "pot"
        ? new THREE.CylinderGeometry(1, 0.8, 1, 24, 1)
        : p.kind === "shade"
          ? new THREE.CylinderGeometry(0.42, 1, 1, 28, 1)
          : new THREE.CylinderGeometry(1, 1, 1, 20, 1);
  g.scale(p.sx, p.sy, p.sz);
  if (p.axis === "x") g.rotateZ(-Math.PI / 2);
  else if (p.axis === "z") g.rotateX(Math.PI / 2);
  g.translate(p.x, p.y, p.z);
  // The static mesh merges everything into one geometry: same attribute set, and indexed like the
  // RoundedBoxGeometry boxes (mergeGeometries refuses a mix).
  for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
  if (!g.index) g.setIndex([...Array(g.getAttribute("position").count).keys()]);
  return g;
}

/**
 * Render cameras in plan-local space. A still camera is the pose itself (16:9, vertical FOV); a
 * pano camera stands at the same eye but LEVEL, facing the pose's heading: Blender's equirect
 * camera puts its forward direction at the image centre, which is where the app opens the pano.
 */
export function roomCameras(layout: PlanLayout): THREE.PerspectiveCamera[] {
  const pose: RoomPose = { eye: new THREE.Vector3(), target: new THREE.Vector3(), fov: 55 };
  const local = new THREE.Vector3(PLAN_ORIGIN.x, PLAN_ORIGIN.y, PLAN_ORIGIN.z + layout.offsetZ);
  return layout.rooms.map((room) => {
    const spec = roomViewFor(layout.unitId, room.id);
    roomPose(layout, room.id, pose);
    pose.eye.sub(local);
    pose.target.sub(local);
    if (spec.type === "pano") pose.target.y = pose.eye.y;
    const size = RENDER_SIZE[spec.type];
    const cam = new THREE.PerspectiveCamera(pose.fov, size.w / size.h, 0.05, 500);
    cam.name = `cam_${room.id}`;
    cam.position.copy(pose.eye);
    cam.lookAt(pose.target);
    // → glTF extras → Blender custom properties (read by the README's setup script).
    cam.userData = { room: room.id, view: spec.type, fov_y: pose.fov, width: size.w, height: size.h, file: `${room.id}.jpg` };
    return cam;
  });
}

export async function exportPlanGLB(layout: PlanLayout, tex: Tex): Promise<void> {
  const scene = buildPlanExportScene(layout, tex);
  const glb = (await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true })) as ArrayBuffer;
  const url = URL.createObjectURL(new Blob([glb], { type: "model/gltf-binary" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `plan_${layout.unitId}.glb`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  console.info(`[plan] exported plan_${layout.unitId}.glb (${(glb.byteLength / 1048576).toFixed(1)} MB) — see README → Baked lighting`);
}

/** Installs window.__exportPlanGLB in debug builds; returns the cleanup. */
export function registerPlanExport(getLayout: () => PlanLayout, tex: Tex): () => void {
  if (!DEBUG || typeof window === "undefined") return () => undefined;
  const w = window as unknown as { __exportPlanGLB?: () => Promise<void> };
  w.__exportPlanGLB = () => exportPlanGLB(getLayout(), tex);
  return () => {
    delete w.__exportPlanGLB;
  };
}
