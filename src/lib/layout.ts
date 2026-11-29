/**
 * Tower layout — the single source of truth for where every unit lives in world space.
 * The procedural tower, the hit planes and the camera poses all read from here, so a
 * future GLB only has to honour these numbers (or replace this module).
 *
 * World axes: +Y up, tower centred on the origin. θ = 0 looks along +Z.
 * Line A faces +Z (south/ocean), B +X (east/ocean), C −Z (north/bay), D −X (west/bay).
 */
import { useSyncExternalStore } from "react";
import * as THREE from "three";
import { FLOOR_COUNT, LINES, type Line, parseUnitId } from "@/data/units";

export const HALF = 11; // half footprint (m) — 22 × 22 m floor plate
export const FLOOR_H = 3.4; // floor-to-floor (m)
export const SLAB_T = 0.34; // slab thickness (m)
export const PODIUM_H = 9; // podium / lobby height (m)
export const TOWER_TOP = PODIUM_H + FLOOR_COUNT * FLOOR_H;
export const CROWN_H = 11;

export const LINE_INDEX: Record<Line, number> = { A: 0, B: 1, C: 2, D: 3 };

interface Face {
  normal: THREE.Vector3;
  tangent: THREE.Vector3; // left→right when looking at the face from outside
  rotY: number; // rotation that maps local +Z onto the face normal
}

export const FACES: Record<Line, Face> = {
  A: { normal: new THREE.Vector3(0, 0, 1), tangent: new THREE.Vector3(1, 0, 0), rotY: 0 },
  B: { normal: new THREE.Vector3(1, 0, 0), tangent: new THREE.Vector3(0, 0, -1), rotY: Math.PI / 2 },
  C: { normal: new THREE.Vector3(0, 0, -1), tangent: new THREE.Vector3(-1, 0, 0), rotY: Math.PI },
  D: { normal: new THREE.Vector3(-1, 0, 0), tangent: new THREE.Vector3(0, 0, 1), rotY: -Math.PI / 2 },
};

export function floorBaseY(floor: number): number {
  return PODIUM_H + (floor - 1) * FLOOR_H;
}

/** Undulating balcony depth — the façade "wave" that gives the tower its signature. */
export function balconyDepth(floor: number, lineIdx: number): number {
  return 1.1 + 1.05 * (0.5 + 0.5 * Math.sin(floor * 0.36 + lineIdx * 1.25));
}

export interface UnitFrame {
  floor: number;
  line: Line;
  lineIdx: number;
  /** Centre of the unit's hit plane (outer balcony edge, mid-height). */
  center: THREE.Vector3;
  normal: THREE.Vector3;
  tangent: THREE.Vector3;
  rotY: number;
  width: number;
  height: number;
  depth: number; // balcony depth for this unit
}

const frameCache = new Map<string, UnitFrame>();

export function unitFrame(floor: number, line: Line): UnitFrame {
  const key = `${floor}${line}`;
  const hit = frameCache.get(key);
  if (hit) return hit;
  const face = FACES[line];
  const lineIdx = LINE_INDEX[line];
  const depth = balconyDepth(floor, lineIdx);
  const center = face.normal
    .clone()
    .multiplyScalar(HALF + depth + 0.04)
    .setY(floorBaseY(floor) + FLOOR_H / 2);
  const f: UnitFrame = {
    floor,
    line,
    lineIdx,
    center,
    normal: face.normal,
    tangent: face.tangent,
    rotY: face.rotY,
    width: HALF * 2,
    height: FLOOR_H,
    depth,
  };
  frameCache.set(key, f);
  return f;
}

/* ───────────── model overrides (real GLB) ─────────────
 * A loaded GLB registers frames measured from its own `unit_L19_A` nodes and its real height.
 * Everything downstream (hit planes, facade camera, hover card, hero framing) reads through
 * these accessors, so swapping the procedural tower for a model needs no other code changes. */
let frameOverride: Map<string, UnitFrame> | null = null;
let towerTopOverride: number | null = null;
let version = 0;
const listeners = new Set<() => void>();

export function setModelLayout(frames: Map<string, UnitFrame> | null, top: number | null): void {
  frameOverride = frames;
  towerTopOverride = top;
  version++;
  for (const l of listeners) l();
}

/** Re-render when a model (un)registers its layout. */
export function useLayoutVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
    () => 0,
  );
}

/** Roof height (m) — measured from the model when one is loaded. */
export function towerTop(): number {
  return towerTopOverride ?? TOWER_TOP;
}

export function unitFrameById(id: string): UnitFrame | null {
  if (frameOverride) return frameOverride.get(id) ?? null;
  const p = parseUnitId(id);
  return p ? unitFrame(p.floor, p.line) : null;
}

/** Iterate all unit frames in inventory order. */
export function allUnitFrames(): UnitFrame[] {
  if (frameOverride) return [...frameOverride.values()];
  const out: UnitFrame[] = [];
  for (let f = 1; f <= FLOOR_COUNT; f++) for (const l of LINES) out.push(unitFrame(f, l));
  return out;
}

/* ───────────────────────── camera poses ───────────────────────── */

/**
 * A camera pose in cylindrical coordinates around the tower axis.
 * Interpolating θ/r/y (not xyz) makes every flight orbit *around* the tower, never through it.
 */
export interface Pose {
  theta: number;
  radius: number;
  y: number;
  target: THREE.Vector3;
}

export function makePose(theta = 0, radius = 1, y = 0, target = new THREE.Vector3()): Pose {
  return { theta, radius, y, target };
}

export function copyPose(out: Pose, src: Pose): Pose {
  out.theta = src.theta;
  out.radius = src.radius;
  out.y = src.y;
  out.target.copy(src.target);
  return out;
}

export function poseToPosition(p: Pose, out: THREE.Vector3): THREE.Vector3 {
  return out.set(Math.sin(p.theta) * p.radius, p.y, Math.cos(p.theta) * p.radius);
}

export function poseFromCamera(position: THREE.Vector3, target: THREE.Vector3, out: Pose): Pose {
  out.theta = Math.atan2(position.x, position.z);
  out.radius = Math.hypot(position.x, position.z);
  out.y = position.y;
  out.target.copy(target);
  return out;
}

/** Shortest signed angular difference b − a in (−π, π]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function mixPose(a: Pose, b: Pose, t: number, out: Pose): Pose {
  out.theta = a.theta + angleDelta(a.theta, b.theta) * t;
  out.radius = a.radius + (b.radius - a.radius) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.target.lerpVectors(a.target, b.target, t);
  return out;
}

const tmpPos = new THREE.Vector3();

/**
 * Close-up pose for a unit: stand off the façade far enough that the full 22 m unit
 * width fits the *horizontal* FOV (so portrait phones back off automatically).
 */
/**
 * @param rightInset fraction of the viewport width covered by right-hand UI (detail panel or
 *   availability drawer). The unit is fitted to — and centred in — the free area to its left.
 */
export function facadePose(id: string, fovDeg: number, aspect: number, out: Pose, rightInset = 0.28): Pose {
  const f = unitFrameById(id);
  if (!f) return out;
  const vHalf = THREE.MathUtils.degToRad(fovDeg) / 2;
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const inset = aspect > 1 ? THREE.MathUtils.clamp(rightInset, 0, 0.6) : 0;
  const fitW = (f.width * 2) / 2 / Math.tan(hHalf) / (1 - inset);
  const fitH = (f.height * 3.2) / 2 / Math.tan(vHalf);
  const dist = Math.max(fitW, fitH, 24);
  // Slight 3/4 angle + raised eye: reads as architecture photography, not a flat elevation.
  tmpPos
    .copy(f.center)
    .addScaledVector(f.normal, dist)
    .addScaledVector(f.tangent, dist * 0.22)
    .setY(f.center.y + 2.2);
  out.theta = Math.atan2(tmpPos.x, tmpPos.z);
  out.radius = Math.hypot(tmpPos.x, tmpPos.z);
  out.y = tmpPos.y;
  // Shift the aim right by the inset (in NDC) so the unit lands centred in the free area.
  out.target.copy(f.center).addScaledVector(f.tangent, dist * Math.tan(hHalf) * inset);
  // Portrait: the detail sheet owns the bottom half — aim low so the unit sits in the top third.
  if (aspect < 1) out.target.y -= dist * Math.tan(vHalf) * 0.5;
  return out;
}

/** Hero framing distance so the whole tower + crown fits the frame at any aspect. */
export function heroRadius(fovDeg: number, aspect: number): number {
  const vHalf = THREE.MathUtils.degToRad(fovDeg) / 2;
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const h = (towerTopOverride ?? TOWER_TOP + CROWN_H) + 18;
  const byH = h / 2 / Math.tan(vHalf);
  const byW = (HALF * 2 + 26) / 2 / Math.tan(hHalf);
  return Math.max(byH, byW) * 1.08;
}
