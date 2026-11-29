/**
 * Plan-state orbit model. Pure mutable state — written by input handlers (PlanControls),
 * integrated once per frame (stepOrbit) and read by CameraRig. Never React state.
 *
 *   yaw    — unconstrained (full 360°)
 *   polar  — angle from vertical, clamped to [28°, 55°] (elevation 35°–62°: never flat, never top-down)
 *   inertia: release velocity decays with maath damp → identical feel at 60 Hz and 120 Hz.
 */
import * as easing from "maath/easing";
import * as THREE from "three";

const DEG = Math.PI / 180;
export const POLAR_MIN = 28 * DEG;
export const POLAR_MAX = 55 * DEG;
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 1.4;
/**
 * Narrow FOV = the scale-model read (a physical model photographed from across the table).
 * fitRadius() derives the distance from it, so the plan still fills the frame.
 */
export const PLAN_FOV = 24;
const START_YAW = 38 * DEG;
const START_POLAR = 52 * DEG; // 38° above the horizontal

export const orbit = {
  yaw: START_YAW,
  polar: START_POLAR,
  yawVel: 0,
  polarVel: 0,
  zoom: 1,
  /** <1 when a room is focused. */
  focus: 1,
  radius: 70,
  fit: 70,
  dragging: false,
  center: new THREE.Vector3(),
  target: new THREE.Vector3(),
  goal: new THREE.Vector3(),
};

export function clampPolar(p: number): number {
  return Math.min(POLAR_MAX, Math.max(POLAR_MIN, p));
}

export function resetOrbit(center: THREE.Vector3, fit: number): void {
  orbit.yaw = START_YAW;
  orbit.polar = START_POLAR;
  orbit.yawVel = 0;
  orbit.polarVel = 0;
  orbit.zoom = 1;
  orbit.focus = 1;
  orbit.fit = fit;
  orbit.radius = fit;
  orbit.dragging = false;
  orbit.center.copy(center);
  orbit.target.copy(center);
  orbit.goal.copy(center);
}

export function fitRadius(diag: number, fovDeg: number, aspect: number): number {
  const vHalf = THREE.MathUtils.degToRad(fovDeg) / 2;
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  return (diag / 2 / Math.tan(Math.min(vHalf, hHalf))) * (aspect < 0.8 ? 1.12 : 1.08);
}

export function stepOrbit(dt: number, reduced: boolean): void {
  if (!orbit.dragging) {
    orbit.yaw += orbit.yawVel * dt;
    orbit.polar += orbit.polarVel * dt;
    easing.damp(orbit, "yawVel", 0, reduced ? 0.001 : 0.65, dt);
    easing.damp(orbit, "polarVel", 0, reduced ? 0.001 : 0.45, dt);
  }
  if (orbit.polar <= POLAR_MIN || orbit.polar >= POLAR_MAX) {
    orbit.polar = clampPolar(orbit.polar);
    orbit.polarVel = 0;
  }
  easing.damp(orbit, "radius", orbit.fit * orbit.zoom * orbit.focus, reduced ? 0.001 : 0.32, dt);
  easing.damp3(orbit.target, orbit.goal, reduced ? 0.001 : 0.5, dt);
}

const dir = new THREE.Vector3();
const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
const camUp = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Camera position + look target for the current orbit. A screen-space pan keeps the model
 * clear of the UI: right-of-centre on landscape (panel left), top half on portrait (sheet bottom).
 */
export function orbitCamera(fovDeg: number, aspect: number, outPos: THREE.Vector3, outTarget: THREE.Vector3): void {
  const sp = Math.sin(orbit.polar);
  dir.set(Math.sin(orbit.yaw) * sp, Math.cos(orbit.polar), Math.cos(orbit.yaw) * sp);
  outTarget.copy(orbit.target);
  outPos.copy(outTarget).addScaledVector(dir, orbit.radius);

  fwd.copy(dir).negate();
  right.crossVectors(fwd, UP).normalize();
  camUp.crossVectors(right, fwd);
  const vHalf = THREE.MathUtils.degToRad(fovDeg) / 2;
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  let px = 0;
  let py = 0;
  if (aspect > 1.15) px = -orbit.radius * Math.tan(hHalf) * 0.2;
  else if (aspect < 0.8) py = -orbit.radius * Math.tan(vHalf) * 0.22; // clear of the peeking bottom sheet
  outPos.addScaledVector(right, px).addScaledVector(camUp, py);
  outTarget.addScaledVector(right, px).addScaledVector(camUp, py);
}

/**
 * Two-finger pan: slide the orbit target across the floor so the model follows the fingers.
 * Screen px → metres at the target's depth; vertical drags are stretched by 1/cos(polar) because
 * the floor is seen at an angle. Clamped to `limit` metres around the plan centre.
 */
export function panBy(dxPx: number, dyPx: number, viewportH: number, limit: number): void {
  const k = (2 * orbit.radius * Math.tan(THREE.MathUtils.degToRad(PLAN_FOV) / 2)) / Math.max(1, viewportH);
  const cy = Math.cos(orbit.yaw);
  const sy = Math.sin(orbit.yaw);
  const along = (dyPx * k) / Math.max(0.35, Math.cos(orbit.polar));
  // screen-right on the floor = (cos yaw, 0, −sin yaw); away from the camera = (−sin yaw, 0, −cos yaw)
  orbit.goal.x += -dxPx * k * cy + along * -sy;
  orbit.goal.z += dxPx * k * sy + along * -cy;
  const ox = orbit.goal.x - orbit.center.x;
  const oz = orbit.goal.z - orbit.center.z;
  const d = Math.hypot(ox, oz);
  if (d > limit) {
    orbit.goal.x = orbit.center.x + (ox / d) * limit;
    orbit.goal.z = orbit.center.z + (oz / d) * limit;
  }
}

/** XZ direction from the model towards the camera (for the wall cutaway). */
export function cameraDirXZ(out: THREE.Vector2): THREE.Vector2 {
  return out.set(Math.sin(orbit.yaw), Math.cos(orbit.yaw));
}
