/**
 * Mutable, non-reactive bridge between the WebGL frame loop and the DOM.
 * Per-frame values (pointer, projected screen positions) live here, never in React state,
 * so 60–120Hz updates never trigger a React render.
 */
import type { RoomId } from "./plan";

export const bridge = {
  /** Pointer in CSS px, written by a window listener. */
  pointer: { x: -9999, y: -9999, nx: 0, ny: 0, active: false },
  /** Type of the last pointer that went down ("touch" → tap-to-preview, tap-again-to-enter). */
  lastPointerType: "mouse" as string,
  /** DOM node of the projected hover card; Projector writes its transform every frame. */
  hoverCardEl: null as HTMLDivElement | null,
  /** Programs are compiling asynchronously under the loader: the clock holds R3F until done. */
  precompiling: false,
  /** The post-processing composer (Effects writes it) so its passes can be precompiled too. */
  composer: null as unknown,
  /** Latest perf sample (for the debug HUD). */
  perf: {
    calls: 0,
    triangles: 0,
    fps: 60,
    dpr: 1,
    /** Draw calls per pass for the last frame (see PerfProbe). */
    breakdown: { scene: 0, post: 0, room: 0, overlay: 0, shadow: 0 },
    prewarm: { materials: 0, ms: 0 },
  },
  /** Stats of the loaded GLB tower (null when procedural). */
  glbStats: null as null | Record<string, unknown>,
  /** Hero scroll progress 0..1 from Lenis. */
  scroll: 0,
  /** Plan room labels; PlanProjector writes their transforms every frame. */
  roomLabelEls: {} as Partial<Record<RoomId, HTMLElement>>,
  /** Pixels travelled by the current plan drag — clicks after a drag are ignored. */
  planDragPx: 0,
  /** True while the plan camera flies into / out of a room — orbit input is ignored. */
  planFlight: false,
  /** Room hotspot markers; RoomView writes their transform/opacity every frame. */
  hotspotEls: {} as Record<string, HTMLElement>,
  /** Type of the room view on screen (RoomView writes, controls read). */
  roomType: "still" as "still" | "pano",
};

/** The last press came from a finger or pen (no hover exists, so taps preview first). */
export function isTouchPress(): boolean {
  return bridge.lastPointerType === "touch" || bridge.lastPointerType === "pen";
}

if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    (e) => {
      bridge.lastPointerType = e.pointerType || "mouse";
    },
    { passive: true, capture: true },
  );
  window.addEventListener(
    "pointermove",
    (e) => {
      bridge.pointer.x = e.clientX;
      bridge.pointer.y = e.clientY;
      bridge.pointer.nx = (e.clientX / window.innerWidth) * 2 - 1;
      bridge.pointer.ny = -((e.clientY / window.innerHeight) * 2 - 1);
      bridge.pointer.active = e.pointerType === "mouse";
    },
    { passive: true },
  );
}
