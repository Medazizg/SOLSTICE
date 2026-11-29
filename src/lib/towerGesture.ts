/**
 * Façade gesture offsets: pure mutable state, written by TowerControls and applied by CameraRig
 * on top of the framed façade pose (never React state).
 *
 *   theta  orbit around the tower axis (rad), clamped so the selected residence stays in view
 *   lift   eye height, as a fraction of the framing distance
 *   panX/Y screen-plane pan, as a fraction of the framing distance
 *   zoom   dolly towards the aim point (1 = framed, < 1 closer)
 *
 * Every navigation (new unit, back, plan) resets them, so a new residence always lands framed.
 * Orbit inertia decays with maath damp, so it feels the same at 60 Hz and 120 Hz.
 */
import * as easing from "maath/easing";

export const THETA_MAX = 0.9;
export const LIFT_MAX = 0.4;
export const PAN_MAX = 0.3;
export const ZOOM_MIN = 0.45;
export const ZOOM_MAX = 1.6;

export const towerGesture = {
  theta: 0,
  thetaVel: 0,
  lift: 0,
  panX: 0,
  panY: 0,
  zoom: 1,
  dragging: false,
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function clampGesture(): void {
  const g = towerGesture;
  g.theta = clamp(g.theta, -THETA_MAX, THETA_MAX);
  g.lift = clamp(g.lift, -LIFT_MAX, LIFT_MAX);
  g.panX = clamp(g.panX, -PAN_MAX, PAN_MAX);
  g.panY = clamp(g.panY, -PAN_MAX, PAN_MAX);
  g.zoom = clamp(g.zoom, ZOOM_MIN, ZOOM_MAX);
}

export function resetGesture(): void {
  Object.assign(towerGesture, { theta: 0, thetaVel: 0, lift: 0, panX: 0, panY: 0, zoom: 1, dragging: false });
}

/** Per-frame inertia after a flick. */
export function stepGesture(delta: number, reduced: boolean): void {
  const g = towerGesture;
  if (g.dragging || g.thetaVel === 0) return;
  g.theta += g.thetaVel * delta;
  if (Math.abs(g.theta) >= THETA_MAX) g.thetaVel = 0; // hit the stop: no bounce
  clampGesture();
  easing.damp(g, "thetaVel", 0, reduced ? 0.001 : 0.35, delta);
  if (Math.abs(g.thetaVel) < 1e-3) g.thetaVel = 0;
}
