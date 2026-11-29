/**
 * Room look model (mutable, never React state).
 *  · pano:  yaw (free) / pitch (limited) / fov (zoom), damped drag with release inertia, idle
 *           drift, and an `aim` that eases the view onto a clicked hotspot
 *  · still: Ken Burns progress (scale 1.0 → 1.06 over 20 s)
 * Image-UV ↔ direction mapping is shared by the sphere, the camera and the hotspots, so they can
 * never disagree.
 */
import * as easing from "maath/easing";
import * as THREE from "three";

const DEG = Math.PI / 180;
export const FOV_MIN = 38;
export const FOV_MAX = 85;
export const FOV_DEFAULT = 55;
/** Vertical range: at most ±60°, and never so far that the view's edge reaches a pole. */
export const PITCH_CAP = 60 * DEG;
export function pitchLimit(fov = look.fov): number {
  return Math.min(PITCH_CAP, 88 * DEG - (fov * DEG) / 2);
}
/** A clicked hotspot zooms in by this much (moving "toward" it). */
const AIM_ZOOM = 0.72;

export const KEN_BURNS = { from: 1, to: 1.06, seconds: 20 };

export const look = {
  yaw: 0,
  pitch: 0,
  yawVel: 0,
  pitchVel: 0,
  fov: FOV_DEFAULT,
  fovTarget: FOV_DEFAULT,
  /** FOV the view opened at (= the render camera); aiming zooms relative to it. */
  fovHome: FOV_DEFAULT,
  dragging: false,
  /** Seconds since the last interaction: drift resumes after a pause. */
  idle: 0,
  drift: { v: 0 },
  /** Hotspot the pano is easing towards, or null. */
  aim: null as null | { yaw: number; pitch: number },
  /** Ken Burns: seconds the current still has been on screen. */
  kenBurns: 0,
};

/**
 * Inverted-sphere convention: SphereGeometry, then geometry.scale(-1, 1, 1).
 * Image (u, v) with v down maps to: φ = 2πu, θ = πv (from +Y),
 * dir = (cosφ·sinθ, cosθ, sinφ·sinθ).
 */
export function dirFromUV(u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
  const phi = u * Math.PI * 2;
  const theta = v * Math.PI;
  return out.set(Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta));
}

const yawOf = (u: number) => u * Math.PI * 2;
const pitchOf = (v: number) => Math.PI / 2 - v * Math.PI;

/**
 * Open a view the way its render camera saw it: the image centre (u = 0.5, which Blender's
 * equirect camera puts straight ahead) at the camera's pitch and vertical FOV.
 */
export function resetLook(pitch: number, fov: number): void {
  look.yaw = yawOf(0.5);
  look.fovHome = THREE.MathUtils.clamp(fov, FOV_MIN, FOV_MAX);
  look.fov = look.fovTarget = look.fovHome;
  look.pitch = THREE.MathUtils.clamp(pitch, -pitchLimit(), pitchLimit());
  look.yawVel = 0;
  look.pitchVel = 0;
  look.idle = 0;
  look.drift.v = 0;
  look.aim = null;
  look.kenBurns = 0;
}

/** Ease the pano onto an image point and move in a little. */
export function aimLook(u: number, v: number): void {
  touchLook();
  look.yawVel = 0;
  look.pitchVel = 0;
  look.fovTarget = THREE.MathUtils.clamp(look.fovHome * AIM_ZOOM, FOV_MIN, FOV_MAX);
  look.aim = { yaw: yawOf(u), pitch: THREE.MathUtils.clamp(pitchOf(v), -pitchLimit(look.fovTarget), pitchLimit(look.fovTarget)) };
}

/** Back out to the opening FOV (a hotspot card was closed). */
export function releaseAim(): void {
  look.aim = null;
  look.fovTarget = look.fovHome;
}

export function lookDir(out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(look.pitch);
  return out.set(Math.cos(look.yaw) * c, Math.sin(look.pitch), Math.sin(look.yaw) * c);
}

export function stepLook(dt: number, reduced: boolean): void {
  look.idle += dt;
  if (look.aim && !look.dragging) {
    easing.dampAngle(look, "yaw", look.aim.yaw, reduced ? 0.001 : 0.5, dt);
    easing.damp(look, "pitch", look.aim.pitch, reduced ? 0.001 : 0.5, dt);
  } else if (!look.dragging) {
    look.yaw += look.yawVel * dt;
    look.pitch += look.pitchVel * dt;
    easing.damp(look, "yawVel", 0, reduced ? 0.001 : 0.6, dt);
    easing.damp(look, "pitchVel", 0, reduced ? 0.001 : 0.45, dt);
    // A slow, heavy idle drift eases in after 6 s without input (never under reduced motion).
    easing.damp(look.drift, "v", !reduced && look.idle > 6 ? 0.025 : 0, 2.2, dt);
    look.yaw += look.drift.v * dt;
  }
  easing.damp(look, "fov", look.fovTarget, reduced ? 0.001 : 0.4, dt);
  const lim = pitchLimit();
  if (Math.abs(look.pitch) >= lim) {
    look.pitch = Math.sign(look.pitch) * lim;
    look.pitchVel = 0;
  }
}

/** Ken Burns scale for a still that has been on screen `look.kenBurns` seconds. */
export function kenBurnsScale(reduced: boolean): number {
  if (reduced) return KEN_BURNS.from;
  const t = Math.min(1, look.kenBurns / KEN_BURNS.seconds);
  // Sine in-out: starts at rest, so the first frame equals the fly-in's last one.
  const e = 0.5 - 0.5 * Math.cos(Math.PI * t);
  return KEN_BURNS.from + (KEN_BURNS.to - KEN_BURNS.from) * e;
}

/** Any input cancels drift and an in-flight aim. */
export function touchLook(): void {
  look.idle = 0;
  look.drift.v = 0;
  look.aim = null;
}
