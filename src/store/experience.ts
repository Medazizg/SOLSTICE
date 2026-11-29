/**
 * The experience state machine. ONE source of truth for "where are we".
 *
 *   hero ──SELECT_UNIT──▶ facade ──OPEN_PLAN──▶ plan ──ENTER_ROOM──▶ room
 *    ▲                     │  ▲ SELECT_UNIT        │  ▲                 │
 *    └──────── BACK ───────┘  └────── BACK ────────┘  └───── BACK ──────┘
 *    ◀──────────────────────── HOME (from anywhere) ────────────────────
 *
 * hero↔facade and facade↔facade are CAMERA moves; facade↔plan and plan↔room are CROSS-FADES.
 *
 * `mode` is the logical state and changes instantly. `viewScene` is what WebGL is actually
 * rendering: during a cross-fade it flips one frame later, right after the outgoing frame has
 * been snapshotted (see canvas/Crossfade.tsx). The camera never reads React state: CameraRig
 * subscribes to this store outside React and reads it with getState() inside useFrame.
 */
import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { getUnit } from "@/data/units";
import type { RoomId } from "@/lib/plan";
import { type Quality, TIERS } from "@/lib/quality";

export type Mode = "hero" | "facade" | "plan" | "room";
/** flythrough = camera flight first, then a cross-fade once the destination is ready. */
export type TransitionKind = "camera" | "crossfade" | "flythrough" | "none";
/** The WebGL scene currently on screen. */
export type ViewScene = "tower" | "plan" | "room";

export type MachineEvent =
  | { type: "SELECT_UNIT"; id: string }
  | { type: "BACK" }
  | { type: "HOME" }
  | { type: "OPEN_PLAN" }
  | { type: "ENTER_ROOM"; roomId: RoomId }
  | { type: "EXIT_ROOM" };

type EventType = MachineEvent["type"];

const TRANSITIONS: Record<Mode, Partial<Record<EventType, Mode>>> = {
  hero: { SELECT_UNIT: "facade" },
  facade: { SELECT_UNIT: "facade", BACK: "hero", HOME: "hero", OPEN_PLAN: "plan" },
  // SELECT_UNIT from plan/room (availability panel) dissolves back to the tower on the new unit.
  plan: { BACK: "facade", HOME: "hero", ENTER_ROOM: "room", SELECT_UNIT: "facade" },
  room: { BACK: "plan", HOME: "hero", EXIT_ROOM: "plan", ENTER_ROOM: "room", SELECT_UNIT: "facade" },
};

const KIND: Record<`${Mode}>${Mode}`, TransitionKind> = {
  "hero>hero": "none",
  "hero>facade": "camera",
  "hero>plan": "crossfade",
  "hero>room": "crossfade",
  "facade>hero": "camera",
  "facade>facade": "camera",
  "facade>plan": "crossfade",
  "facade>room": "crossfade",
  "plan>hero": "crossfade",
  "plan>facade": "crossfade",
  "plan>plan": "camera",
  "plan>room": "flythrough",
  "room>hero": "crossfade",
  "room>facade": "crossfade",
  "room>plan": "crossfade",
  "room>room": "crossfade",
};

/** Phase gate — every state is live as of phase 3. */
export const ENABLED_MODES: ReadonlySet<Mode> = new Set<Mode>(["hero", "facade", "plan", "room"]);

/** Which WebGL scene a logical mode renders. */
export function sceneForMode(mode: Mode): ViewScene {
  return mode === "plan" ? "plan" : mode === "room" ? "room" : "tower";
}

export type { Quality } from "@/lib/quality";

interface ExperienceState {
  mode: Mode;
  prevMode: Mode;
  transition: TransitionKind;
  /** Increments on every accepted transition — subscribers key animations off it. */
  transitionId: number;
  selectedId: string | null;
  hoveredId: string | null;
  roomId: RoomId | null;

  /** Plan sub-state. */
  viewScene: ViewScene;
  /** Room actually rendered (flips at the swap, like viewScene). Kept after leaving for the fly-out. */
  viewRoomId: RoomId | null;
  /** A cross-fade is waiting on an image decode. */
  viewLoading: boolean;
  hoveredRoomId: RoomId | null;
  focusedRoomId: RoomId | null;

  /** Availability drawer (LAYER 3 UI state — the camera only reads it for composition). */
  availabilityOpen: boolean;

  /** Boot sequence. */
  sceneReady: boolean;
  loaderDone: boolean;

  reducedMotion: boolean;
  quality: Quality;
  dpr: number;
  /** `?tier=` or the quality toggle pinned the tier: PerformanceMonitor must not change it. */
  qualityPinned: boolean;
  /** Tier the device probe chose: "Auto" returns here, and runtime upgrades never exceed it. */
  autoQuality: Quality;
  /** WebGL health: unavailable (no context at all) or lost → the static fallback shows. */
  webgl: "ok" | "unavailable" | "lost";
  /** Remount key for the canvas (bumped to rebuild after a context loss). */
  canvasKey: number;
  /** canvasKey of the canvas that has presented real frames (the fallback lifts when they match). */
  canvasReady: number;
  /** The plan's assets have been requested (hover intent or navigation): mount the dollhouse. */
  planRequested: boolean;

  send: (e: MachineEvent) => boolean;
  can: (type: EventType) => boolean;
  setHovered: (id: string | null) => void;
  setHoveredRoom: (id: RoomId | null) => void;
  setFocusedRoom: (id: RoomId | null) => void;
  setViewScene: (v: ViewScene, roomId?: RoomId | null) => void;
  setViewLoading: (v: boolean) => void;
  setAvailabilityOpen: (v: boolean) => void;
  setSceneReady: () => void;
  setCanvasReady: () => void;
  setLoaderDone: () => void;
  setReducedMotion: (v: boolean) => void;
  setQuality: (q: Quality, pinned?: boolean) => void;
  setAutoQuality: (q: Quality) => void;
  setWebgl: (v: "ok" | "unavailable" | "lost") => void;
  rebuildCanvas: () => void;
  requestPlan: () => void;
}

export const useExperience = create<ExperienceState>()(
  subscribeWithSelector((set, get) => ({
    mode: "hero",
    prevMode: "hero",
    transition: "none",
    transitionId: 0,
    selectedId: null,
    hoveredId: null,
    roomId: null,
    viewScene: "tower",
    viewRoomId: null,
    viewLoading: false,
    hoveredRoomId: null,
    focusedRoomId: null,
    availabilityOpen: false,
    sceneReady: false,
    loaderDone: false,
    reducedMotion: false,
    quality: "high",
    dpr: 1.5,
    qualityPinned: false,
    autoQuality: "high",
    webgl: "ok",
    canvasKey: 0,
    canvasReady: -1,
    planRequested: false,

    can: (type) => {
      const next = TRANSITIONS[get().mode][type];
      return !!next && ENABLED_MODES.has(next);
    },

    send: (e) => {
      const s = get();
      const next = TRANSITIONS[s.mode][e.type];
      if (!next) return false;
      if (!ENABLED_MODES.has(next)) {
        if (process.env.NODE_ENV !== "production") console.info(`[machine] "${next}" is gated (later phase).`);
        return false;
      }
      if (e.type === "ENTER_ROOM" && s.mode === "room" && s.roomId === e.roomId) return false;
      if (e.type === "SELECT_UNIT") {
        if (!getUnit(e.id) || (s.mode === "facade" && s.selectedId === e.id)) return false;
      }
      const inPlanFamily = next === "plan" || next === "room";
      const enteringPlan = next === "plan" && s.mode !== "room";
      set({
        prevMode: s.mode,
        mode: next,
        transition: KIND[`${s.mode}>${next}`],
        transitionId: s.transitionId + 1,
        selectedId: e.type === "SELECT_UNIT" ? e.id : next === "hero" ? null : s.selectedId,
        roomId: e.type === "ENTER_ROOM" ? e.roomId : next === "room" ? s.roomId : null,
        // Tower hover never survives a state change into the plan family, nor a selection.
        hoveredId: e.type === "SELECT_UNIT" || inPlanFamily ? null : s.hoveredId,
        hoveredRoomId: inPlanFamily && !enteringPlan ? s.hoveredRoomId : null,
        focusedRoomId: inPlanFamily && !enteringPlan ? s.focusedRoomId : null,
      });
      return true;
    },

    setHovered: (id) => {
      if (get().hoveredId !== id) set({ hoveredId: id });
    },
    setHoveredRoom: (id) => {
      if (get().hoveredRoomId !== id) set({ hoveredRoomId: id });
    },
    setFocusedRoom: (id) => {
      if (get().focusedRoomId !== id) set({ focusedRoomId: id });
    },
    setViewScene: (viewScene, roomId) => set(roomId ? { viewScene, viewRoomId: roomId, viewLoading: false } : { viewScene, viewLoading: false }),
    setViewLoading: (viewLoading) => {
      if (get().viewLoading !== viewLoading) set({ viewLoading });
    },
    setAvailabilityOpen: (availabilityOpen) => {
      if (get().availabilityOpen !== availabilityOpen) set({ availabilityOpen });
    },
    setSceneReady: () => set({ sceneReady: true }),
    setCanvasReady: () => set((s) => ({ canvasReady: s.canvasKey })),
    setLoaderDone: () => set({ loaderDone: true }),
    setReducedMotion: (v) => set({ reducedMotion: v }),
    setQuality: (quality, pinned) => {
      const s = get();
      if (s.qualityPinned && !pinned) return; // pinned via ?tier= — ignore the monitor
      // Never render above the device's real pixel ratio: supersampling is pure cost.
      const device = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
      const dpr = Math.max(1, Math.min(device, TIERS[quality].dpr));
      set({ quality, dpr, qualityPinned: pinned ?? s.qualityPinned });
    },
    setAutoQuality: (autoQuality) => set({ autoQuality }),
    setWebgl: (webgl) => {
      if (get().webgl !== webgl) set({ webgl });
    },
    rebuildCanvas: () => set((s) => ({ canvasKey: s.canvasKey + 1, webgl: "ok" })),
    requestPlan: () => {
      if (!get().planRequested) set({ planRequested: true });
    },
  })),
);
