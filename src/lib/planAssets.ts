/**
 * The dollhouse is NOT part of the first load. Its code (PlanStage + materials, a separate JS
 * chunk) and its PBR textures (~0.9 MB) are fetched the first time they are wanted:
 *
 *   intent      pointer enters / focuses / touches a trigger ("Explore floor plan", the Rooms strip)
 *   navigation  OPEN_PLAN itself, if no intent came first
 *
 * requestPlanAssets() mounts PlanStage (store.planRequested) and returns a promise that resolves
 * once its textures are loaded AND its programs are compiled (PlanStage's PlanReady signal). The
 * façade → plan cross-fade waits on it, so the plan never appears half-built.
 */
import { useExperience } from "@/store/experience";

let resolveReady: (() => void) | null = null;
const ready = new Promise<void>((r) => {
  resolveReady = r;
});
let done = false;

export function requestPlanAssets(): Promise<void> {
  useExperience.getState().requestPlan();
  return ready;
}

/** Called by PlanStage's PlanReady once textures are in and shaders are compiled. */
export function markPlanReady(): void {
  if (done) return;
  done = true;
  resolveReady?.();
}

export function planAssetsReady(): boolean {
  return done;
}

/** Spread onto any element that leads to the plan: hover, focus or touch starts the download. */
export const planIntent = {
  onPointerEnter: () => void requestPlanAssets(),
  onFocus: () => void requestPlanAssets(),
  onTouchStart: () => void requestPlanAssets(),
};
