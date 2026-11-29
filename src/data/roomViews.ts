/**
 * Room view catalogue — the image pipeline's input. Each room resolves to the props of
 * <RoomView roomId src type hotspots />.
 *
 * Renders are per LINE (A–D): room depth follows the unit's area, so each line has its own camera
 * poses. To ship real renders, drop the JPGs in public/renders/<line>/<roomId>.jpg and register
 * the folder in RENDER_SETS (README → "Room views"). Until then every room shows a gradient
 * placeholder generated in code (lib/roomPlaceholder.ts). A registered file that fails to load
 * falls back to that placeholder instead of a black screen.
 *
 * Hotspot position is ALWAYS in image UV space (u → right, v → down, 0..1), for both types, so
 * they can be placed straight from pixel coordinates in the render: u = px / width, v = py / height.
 */
import { type Line, getUnit } from "@/data/units";
import { type RoomId, ROOM_ORDER, type RoomPose, getPlanLayout, roomPose } from "@/lib/plan";

/** still = a framed 16:9 render · pano = an equirectangular 360° render (2:1). */
export type RoomViewType = "still" | "pano";

export interface Hotspot {
  id: string;
  u: number;
  v: number;
  label: string;
  detail?: string;
}

export interface RoomViewSpec {
  roomId: RoomId;
  type: RoomViewType;
  /** Image URL, or `placeholder:<line>:<roomId>:<type>` for a generated stand-in. */
  src: string;
  hotspots: Hotspot[];
}

/** Export sizes (README → "Room views"). Stills are cover-fitted at 16:9. */
export const RENDER_SIZE: Record<RoomViewType, { w: number; h: number }> = {
  still: { w: 2560, h: 1440 },
  pano: { w: 4096, h: 2048 },
};
export const STILL_ASPECT = RENDER_SIZE.still.w / RENDER_SIZE.still.h;

/**
 * Lines whose renders are on disk → their folder. A line can reuse another's set while its own
 * is pending, e.g. `{ A: "/renders/A", B: "/renders/A" }` (the poses will be slightly off).
 */
export const RENDER_SETS: Partial<Record<Line, string>> = {};

interface RoomViewDef {
  type: RoomViewType;
  hotspots: Hotspot[];
}

const DEFS: Record<RoomId, RoomViewDef> = {
  living: {
    type: "pano",
    hotspots: [
      { id: "living-glazing", u: 0.5, v: 0.47, label: "Floor-to-ceiling glazing", detail: "Full-height sliders onto the terrace · 2.7 m clear ceiling" },
      { id: "living-floor", u: 0.44, v: 0.82, label: "Italian oak flooring", detail: "Wide-plank European oak, matt oiled, laid continuous through every room" },
      { id: "living-kitchen", u: 0.9, v: 0.6, label: "Travertine island", detail: "Honed travertine top · lacquered carcass · brass rails" },
      { id: "living-lounge", u: 0.22, v: 0.62, label: "Linen lounge", detail: "Low 0.42 m seat · bespoke linen upholstery" },
    ],
  },
  terrace: {
    type: "pano",
    hotspots: [
      { id: "terrace-view", u: 0.5, v: 0.44, label: "Uninterrupted sea view", detail: "South-facing, nothing between you and the horizon" },
      { id: "terrace-rail", u: 0.57, v: 0.58, label: "Frameless glass balustrade", detail: "1.05 m laminated glass · no posts in the view" },
      { id: "terrace-deck", u: 0.42, v: 0.8, label: "Teak decking", detail: "Grade-A teak, silvering naturally outdoors" },
    ],
  },
  primary: {
    type: "still",
    hotspots: [
      { id: "primary-window", u: 0.4, v: 0.4, label: "Ocean-facing glazing", detail: "Window over a 0.45 m sill · motorised sheers" },
      { id: "primary-bed", u: 0.68, v: 0.62, label: "Walnut headboard joinery", detail: "Integrated reading lights and nightstands" },
      { id: "primary-floor", u: 0.5, v: 0.88, label: "Italian oak flooring", detail: "Wide-plank European oak, matt oiled" },
    ],
  },
  bath: {
    type: "still",
    hotspots: [
      { id: "bath-stone", u: 0.4, v: 0.84, label: "Travertine floor", detail: "Honed travertine, floor and wet walls" },
      { id: "bath-tub", u: 0.32, v: 0.6, label: "Freestanding tub", detail: "Stone composite · set under the window" },
      { id: "bath-brass", u: 0.72, v: 0.5, label: "Brushed brass fittings", detail: "Unlacquered brass, ages to a soft patina" },
    ],
  },
  bedroom2: {
    type: "still",
    hotspots: [
      { id: "bed2-window", u: 0.4, v: 0.4, label: "Bay-view window", detail: "Window over a 0.45 m sill" },
      { id: "bed2-desk", u: 0.72, v: 0.62, label: "Built-in study desk", detail: "Walnut joinery under the window line" },
      { id: "bed2-floor", u: 0.5, v: 0.88, label: "Italian oak flooring", detail: "Wide-plank European oak, matt oiled" },
    ],
  },
};

const FALLBACK_LINE: Line = "A";

export function lineOf(unitId: string | null | undefined): Line {
  return getUnit(unitId)?.line ?? FALLBACK_LINE;
}

export function roomViewFor(unitId: string | null | undefined, roomId: RoomId): RoomViewSpec {
  const line = lineOf(unitId);
  const def = DEFS[roomId];
  const set = RENDER_SETS[line];
  return {
    roomId,
    type: def.type,
    src: set ? `${set}/${roomId}.jpg` : `placeholder:${line}:${roomId}:${def.type}`,
    hotspots: def.hotspots,
  };
}

/** Where a real render for this view belongs (shown on its placeholder). */
export function renderPathFor(line: Line, roomId: RoomId): string {
  return `public/renders/${line}/${roomId}.jpg`;
}

/** Rooms of this residence in walk order (prev / next arrows wrap around). */
export function roomsOf(unitId: string | null | undefined): RoomId[] {
  const present = new Set(getPlanLayout(unitId).rooms.map((r) => r.id));
  return ROOM_ORDER.filter((id) => present.has(id));
}

export function adjacentRoom(unitId: string | null | undefined, roomId: RoomId, dir: 1 | -1): RoomId {
  const rooms = roomsOf(unitId);
  const i = rooms.indexOf(roomId);
  if (i < 0 || rooms.length === 0) return roomId;
  return rooms[(i + dir + rooms.length) % rooms.length] ?? roomId;
}

/**
 * Vertical FOV the plan camera must land on so its last frame matches the image the dissolve
 * reveals. A pano is shown at the pose FOV directly. A 16:9 still is cover-fitted: on a viewport
 * wider than 16:9 its top and bottom are cropped, so the visible vertical FOV is narrower.
 */
export function landingFov(type: RoomViewType, poseFov: number, aspect: number): number {
  if (type === "pano" || aspect <= STILL_ASPECT) return poseFov;
  const halfV = THREE_DEG * poseFov * 0.5;
  const tanHalfH = Math.tan(halfV) * STILL_ASPECT;
  return (2 * Math.atan(tanHalfH / aspect)) / THREE_DEG;
}
const THREE_DEG = Math.PI / 180;

/** Pitch (radians, + = up) of a pose's view direction — a pano opens at this pitch. */
export function posePitch(pose: RoomPose): number {
  const dx = pose.target.x - pose.eye.x;
  const dz = pose.target.z - pose.eye.z;
  return Math.atan2(pose.target.y - pose.eye.y, Math.hypot(dx, dz));
}

/** The saved render camera of a room for a unit (world space). */
export function roomCamera(unitId: string | null | undefined, roomId: RoomId, out: RoomPose): RoomPose {
  return roomPose(getPlanLayout(unitId), roomId, out);
}
