/**
 * Procedural dollhouse floor plan for a unit — pure data, no three.js objects.
 *
 * Plan-local axes: x across the façade (−W/2 … +W/2), z = 0 is the glass line,
 * interior runs to z = −D (back wall), terrace runs to z = +T. Y is up, slab top at y = 0.
 * Interior depth is derived from the unit's SF so room areas add up to the advertised area.
 *
 *   z=-D ┌──────────┬──────────────────────────────┐  back wall (entry door)
 *        │ kitchen  │          corridor            │
 *        │          ├────────┬────┬────────────────┤  z=-Dr (doors)
 *        │ LIVING   │PRIMARY │BATH│   BEDROOM 2    │
 *   z=0  ╞══════════╪════════╪════╪════════════════╡  glass façade
 *        │                TERRACE                  │
 *   z=+T └─────────────────────────────────────────┘  glass rail
 */
import * as THREE from "three";
import { getUnit, type Unit, UNITS } from "@/data/units";
import { LINE_INDEX, balconyDepth } from "./layout";

/** The dollhouse lives far below the water so its rays/frustum never touch the tower. */
export const PLAN_ORIGIN = new THREE.Vector3(0, -400, 0);

/**
 * Real-architecture dimensions (metres). Wrong scale is the first thing that reads as fake,
 * so every number below is a code / catalogue value, not an eyeballed one.
 */
export const DIM = {
  ceiling: 2.7, // finished floor → ceiling
  doorH: 2.1, // clear opening height (header above, up to the ceiling)
  doorW: 0.9, // clear opening width
  sill: 0.45, // window sill (bedrooms + bath); living has full-height sliders to the terrace
  counter: 0.9, // kitchen worktop
  sofaSeat: 0.42,
  sofaBack: 0.82,
  coffeeTable: 0.4,
  diningTable: 0.75,
  chairSeat: 0.45,
  chairBack: 0.85,
  stool: 0.65, // counter stool for a 0.9 m worktop
  bedW: 1.6,
  bedL: 2.0,
  mattressTop: 0.5,
  nightstand: 0.5,
  wardrobe: 2.2,
  vanity: 0.85,
  tub: 0.55,
  desk: 0.75,
  rail: 1.05, // balustrade (≥ 1.0 m EU / 1.07 m US)
  floorFinish: 0.05,
} as const;

/** Finished floor level: the slab top is y = 0, finishes sit on it. Heights below are from FFL. */
export const FFL = DIM.floorFinish;
/** Walls stand on the slab, so they are one finish thicker than the room's clear height. */
export const WALL_H = FFL + DIM.ceiling;
const SQM_TO_SF = 10.7639;

export type RoomId = "living" | "primary" | "bedroom2" | "bath" | "terrace";
export const ROOM_ORDER: readonly RoomId[] = ["living", "primary", "bedroom2", "bath", "terrace"];
export const ROOM_NAMES: Record<RoomId, string> = {
  living: "Living & Kitchen",
  primary: "Primary Bedroom",
  bedroom2: "Bedroom 2",
  bath: "Bath",
  terrace: "Terrace",
};

export type Finish = "oak" | "stone" | "deck" | "slab";

/** PBR surface = one texture set = one instanced draw (see lib/planMaterials.ts). */
export type Surface = "oak" | "travertine" | "wood" | "linen" | "plaster" | "brass";
export const SURFACES: readonly Surface[] = ["oak", "travertine", "wood", "linen", "plaster", "brass"];

/**
 * A surface instance: tint × texture set, a roughness multiplier (uniform roughness is what
 * makes CG read as plastic), an edge radius (no real edge is perfectly sharp) and how much
 * large-scale grunge it carries. `glow` is emissive lift (× albedo): lamp shades glow (> 1, so
 * they bloom); walls carry a small lift.
 */
export interface Mat {
  surface: Surface;
  color: string;
  rough: number;
  radius: number;
  grunge: number;
  glow: number;
  /** Floors: 1 turns the plank direction 90° (planks run along the room's long axis). */
  uvRot?: number;
  /** Drawn in the shared transparent glass mesh (shower screens). */
  glass?: boolean;
}
const HARD = 0.003; // 3 mm chamfer: walls (crisp architecture)
const FURN = 0.02; // 20 mm: joinery, stone, ceramics (rounded edges are what stop it reading as CG)
const SOFT = 0.04; // 40 mm: upholstery, bedding, planting
const mat = (surface: Surface, color: string, rough: number, radius: number, grunge = 0, glow = 0): Mat => ({
  surface,
  color,
  rough,
  radius,
  grunge,
  glow,
});

/*
 * High-key architectural scale-model palette: painted MDF / plaster, matte everywhere (metalness 0,
 * roughness 0.75–1.0) except stone counters and metal accents. Roughness values here are exact:
 * the surfaces carry no roughness map (lib/planMaterials). No grunge or dirt on a painted model.
 */
export const FINISH_MAT: Record<Finish, Mat> = {
  // Oak tint is unused: the plank remap sets #C9A87C → #D7B894 per plank (PLANK in planMaterials).
  oak: mat("oak", "#ffffff", 0.75, 0.002),
  stone: mat("travertine", "#F2EDE6", 0.5, 0.002),
  deck: mat("oak", "#ffffff", 0.75, 0.002),
  slab: mat("plaster", "#EDE4DA", 0.95, 0.004), // floor slab edge
};
export const WALL_MAT = mat("plaster", "#F7F2EC", 0.95, HARD);
export const SILL_MAT = mat("plaster", "#F7F2EC", 0.95, HARD); // the wall below a window
export const CAP_MAT = mat("plaster", "#FAF6F1", 0.95, 0.002); // cut-wall tops (ceiling / soffit tone)
/** Window mullions: thin white frames every 1.2 m along the glazing. */
export const MULLION_MAT = mat("plaster", "#FFFFFF", 0.9, 0.004);
export const MULLION_SPACING = 1.2;

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
export interface Room extends Rect {
  id: RoomId;
  name: string;
  finish: Finish;
  areaM2: number;
  areaSF: number;
}
export type WallKind = "wall" | "glass" | "rail";
export interface WallSeg {
  /** Centre + extents in plan-local space. Length runs along x when `alongX`. */
  cx: number;
  cz: number;
  length: number;
  thickness: number;
  height: number;
  /** Base height (0 = floor). Door headers start at the door head, glass above a sill. */
  y0?: number;
  /** Sill upstands under windows use the sill material instead of plaster. */
  sill?: boolean;
  alongX: boolean;
  kind: WallKind;
  /** Outward normal (xz) for exterior walls — used by the dollhouse cutaway. 0,0 = interior. */
  nx: number;
  nz: number;
}
export interface Block {
  x: number;
  z: number;
  y: number; // base height
  w: number; // along x
  d: number; // along z
  h: number;
  mat: Mat;
}
/** Round instanced primitive (Furniture kit). Unit shape scaled (sx, sy, sz); sy runs along `axis`. */
export type PrimKind = "cyl" | "metal" | "pot" | "shade" | "leaf";
export interface Prim {
  kind: PrimKind;
  x: number;
  y: number; // centre height (plan-local)
  z: number;
  sx: number;
  sy: number;
  sz: number;
  axis: "x" | "y" | "z";
  color: string;
}
/** One soft contact-shadow decal per floor-standing piece. */
export interface Footprint {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
}
export interface PlanLayout {
  unitId: string;
  W: number;
  D: number;
  T: number;
  /** z shift applied to the plan group so the model is centred on PLAN_ORIGIN. */
  offsetZ: number;
  rooms: Room[];
  floors: (Rect & { finish: Finish; y0: number; y1: number; uvRot: number })[];
  walls: WallSeg[];
  blocks: Block[];
  prims: Prim[];
  shadows: Footprint[];
  /** Horizontal diagonal of the whole model (for camera fitting). */
  diag: number;
}

const EXT_T = 0.24;
const INT_T = 0.13;
type SegBase = Omit<WallSeg, "cx" | "cz" | "length" | "alongX">;

/** Wall along x with door openings: each opening gets a header from the door head to the ceiling. */
function wallX(z: number, x0: number, x1: number, gaps: [number, number][], base: SegBase): WallSeg[] {
  const out: WallSeg[] = [];
  let cur = x0;
  for (const [g0, g1] of [...gaps].sort((a, b) => a[0] - b[0])) {
    if (g0 > cur + 0.05) out.push({ ...base, cx: (cur + g0) / 2, cz: z, length: g0 - cur, alongX: true });
    out.push({ ...base, cx: (g0 + g1) / 2, cz: z, length: g1 - g0, alongX: true, y0: FFL + DIM.doorH });
    cur = Math.max(cur, g1);
  }
  if (x1 > cur + 0.05) out.push({ ...base, cx: (cur + x1) / 2, cz: z, length: x1 - cur, alongX: true });
  return out;
}

function wallZ(x: number, z0: number, z1: number, base: SegBase): WallSeg {
  return { ...base, cx: x, cz: (z0 + z1) / 2, length: z1 - z0, alongX: false };
}

function room(id: RoomId, r: Rect, finish: Finish): Room {
  const areaM2 = (r.x1 - r.x0) * (r.z1 - r.z0);
  return { id, name: ROOM_NAMES[id], finish, ...r, areaM2, areaSF: areaM2 * SQM_TO_SF };
}

function buildLayout(unit: Unit): PlanLayout {
  const W = 21;
  const D = Math.max(5.6, unit.sf / SQM_TO_SF / W);
  // Terrace depth follows the tower's balcony wave on this floor (2.2 – 3.2 m).
  const T = 2.2 + 0.95 * (balconyDepth(unit.floor, LINE_INDEX[unit.line]) - 1.1);
  const CORR = 1.3;
  const Dr = D - CORR;
  const xa = -W / 2;
  const xe = W / 2;
  const xL = xa + W * 0.43;
  const xP = xL + W * 0.27;
  const xB = xP + W * 0.11;

  const rooms: Room[] = [
    room("living", { x0: xa, x1: xL, z0: -D, z1: 0 }, "oak"),
    room("primary", { x0: xL, x1: xP, z0: -Dr, z1: 0 }, "oak"),
    room("bath", { x0: xP, x1: xB, z0: -Dr, z1: 0 }, "stone"),
    room("bedroom2", { x0: xB, x1: xe, z0: -Dr, z1: 0 }, "oak"),
    room("terrace", { x0: xa, x1: xe, z0: 0, z1: T }, "deck"),
  ];

  const floors: PlanLayout["floors"] = [
    { x0: xa - 0.3, x1: xe + 0.3, z0: -D - 0.3, z1: T + 0.15, finish: "slab", y0: -0.42, y1: 0, uvRot: 0 },
    // Planks run along each room's long axis.
    ...rooms.map((r) => ({ x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1, finish: r.finish, y0: 0, y1: FFL, uvRot: r.x1 - r.x0 > r.z1 - r.z0 ? 1 : 0 })),
    { x0: xL, x1: xe, z0: -D, z1: -Dr, finish: "oak" as const, y0: 0, y1: FFL, uvRot: 1 },
  ];

  const DW = DIM.doorW;
  const ext = { thickness: EXT_T, height: WALL_H, kind: "wall" as const };
  const int = { thickness: INT_T, height: WALL_H, kind: "wall" as const, nx: 0, nz: 0 };
  const walls: WallSeg[] = [
    // Exterior (cutaway when facing the camera); entry door 0.9 × 2.1 with a header above
    ...wallX(-D, xa - EXT_T / 2, xe + EXT_T / 2, [[xL + 0.5, xL + 0.5 + DW]], { ...ext, nx: 0, nz: -1 }),
    wallZ(xa, -D, 0, { ...ext, nx: -1, nz: 0 }),
    wallZ(xe, -D, 0, { ...ext, nx: 1, nz: 0 }),
    // Interior partitions
    wallZ(xL, -Dr, 0, int),
    wallZ(xP, -Dr, 0, int),
    wallZ(xB, -Dr, 0, int),
    ...wallX(-Dr, xL, xe, [[xL + 0.45, xL + 0.45 + DW], [xP + 0.35, xP + 0.35 + DW], [xB + 0.45, xB + 0.45 + DW]], int),
  ];
  // Glass wall along the terrace, floor to ceiling, in ~3 m panes so each pane can drop
  // independently in the cutaway. White mullions every 1.2 m are added by the renderer.
  const panes = Math.round(W / 3);
  for (let i = 0; i < panes; i++) {
    const a = xa + (i / panes) * W;
    const b = xa + ((i + 1) / panes) * W;
    walls.push({ cx: (a + b) / 2, cz: 0, length: b - a - 0.04, thickness: 0.05, height: WALL_H, y0: 0, alongX: true, kind: "glass", nx: 0, nz: 1 });
  }
  // Terrace glass balustrade (height from the deck finish).
  const rail = { thickness: 0.04, height: FFL + DIM.rail, kind: "rail" as const, nx: 0, nz: 0 };
  walls.push({ ...rail, cx: 0, cz: T, length: W, alongX: true });
  walls.push(wallZ(xa, 0, T, rail), wallZ(xe, 0, T, rail));

  // ── furniture: composite pieces (see "Furniture kit" below), real-world metres ──
  const kit = makeKit();
  const { piece } = kit;
  const CEIL = DIM.ceiling;
  const pendant = (x: number, z: number) => {
    // cord from the ceiling, cone shade r 0.14 × 0.16 lit warm
    const p = piece(x, z, 0, { shadow: false });
    p.prim("shade", 0, 1.73, 0, 0.14, 0.16, 0.14, COL.shade);
    p.cyl(0, (1.81 + CEIL) / 2, 0, 0.005, CEIL - 1.81, COL.metal, "metal");
    p.done();
  };

  // Living & kitchen
  {
    const x0 = xa + 0.12;
    const x1 = xL - 0.07;
    const lw = x1 - x0;
    const kl = 0.6 * Math.floor(Math.min(5.4, lw - 1.8) / 0.6);
    const kx = x0 + 0.2 + kl / 2;
    kit.kitchenRun(kx, -D + 0.12 + 0.3, kl);
    if (D >= 7) {
      const iz = -D + 2.5;
      kit.island(kx, iz);
      for (const o of [-0.8, 0, 0.8]) kit.stool(kx + o, iz + 0.85);
      pendant(kx - 0.6, iz);
      pendant(kx + 0.6, iz);
    }
    // Dining by the glass, west
    const tx = x0 + 2.4;
    const tz = -2.0;
    kit.diningTable(tx, tz);
    kit.chair(tx, tz - 0.78, 0);
    kit.chair(tx, tz + 0.78, 2);
    kit.chair(tx + 0.78, tz, 3);
    kit.chair(tx - 0.78, tz, 1);
    pendant(tx, tz);
    // Lounge: TV wall on the partition, sofa facing it across the rug
    kit.tvWall(x1 - 0.2, -2.0, 3);
    kit.rug(x1 - 1.9, -2.0, 0);
    kit.sofa(x1 - 3.3, -2.0, 1);
    kit.coffeeTable(x1 - 2.0, -2.0, 1);
    kit.armchair(x1 - 1.8, -0.62, 2);
    kit.plant(x0 + 0.35, -0.4);
    kit.plant(x1 - 0.35, -0.4);
  }
  // Primary bedroom
  {
    const x0 = xL + 0.07;
    const x1 = xP - 0.07;
    const cx = (x0 + x1) / 2;
    const z0 = -Dr + 0.07;
    kit.bed(cx, z0 + 1.1, 0);
    kit.rug(cx, z0 + 1.7, 0);
    if (z0 + 3.0 < -0.2) kit.wardrobe(x0 + 0.3, z0 + 2.0, 1);
    kit.armchair(x1 - 0.75, -0.85, 2);
    kit.plant(x1 - 0.35, z0 + 0.4);
  }
  // Bath
  {
    const x0 = xP + 0.07;
    const x1 = xB - 0.07;
    const cx = (x0 + x1) / 2;
    const z0 = -Dr + 0.07;
    kit.bathtub(cx, -0.5, 0);
    kit.shower(x1 - 0.45, z0 + 0.45, 0);
    const vz = z0 + 1.8;
    kit.vanity(x0 + 0.25, vz, 1);
    const tz = vz + 1.05;
    if (tz + 0.25 < -0.92) kit.toilet(x0 + 0.44, tz, 1);
  }
  // Bedroom 2
  {
    const x0 = xB + 0.07;
    const x1 = xe - 0.12;
    const z0 = -Dr + 0.07;
    kit.bed(x1 - 1.1, z0 / 2, 3);
    kit.desk(x0 + 0.3, -1.2, 1);
    kit.chair(x0 + 0.95, -1.2, 3);
    kit.plant(x0 + 0.3, -0.35);
  }
  // Terrace
  {
    const z = T / 2;
    kit.lounger(xa + 1.4, z, 0);
    kit.lounger(xa + 2.3, z, 0);
    const bx = xa + W * 0.6;
    kit.bistroTable(bx, z);
    kit.chair(bx - 0.62, z, 1);
    kit.chair(bx + 0.62, z, 3);
    for (const px of [xa + 0.5, xa + W * 0.42, xa + W * 0.82, xe - 0.5]) kit.plant(px, T - 0.35);
  }
  const { blocks, prims, shadows } = kit;

  return {
    unitId: unit.id,
    W,
    D,
    T,
    offsetZ: (D - T) / 2,
    rooms,
    floors,
    walls,
    blocks,
    prims,
    shadows,
    diag: Math.hypot(W + 0.6, D + T + 0.5),
  };
}

// ── Furniture kit ────────────────────────────────────────────────────────────────────────────
/*
 * Every piece is a COMPOSITE of rounded boxes (Block → the bevelled instanced boxes, radius
 * 0.02–0.03) and round primitives (Prim → instanced cylinders / cones / icosahedra), built in its
 * own local frame and placed + rotated as one object. Local frame: x = width, z = depth with the
 * piece's FRONT facing +z, y = height above the finished floor; `cy` is a part's centre height.
 * Rotation is in quarter turns (0: front +z, 1: +x, 2: −z, 3: −x), so boxes stay axis-aligned
 * (the bevel shader assumes unrotated instances). Each floor-standing piece gets ONE soft contact
 * shadow decal sized to its footprint.
 */
export type Rot = 0 | 1 | 2 | 3;
type Axis = "x" | "y" | "z";

const R = 0.025; // furniture edge radius
const F = {
  soft: mat("linen", "#F6EDE0", 1.0, 0.03),
  softLight: mat("linen", "#FFFDF9", 1.0, 0.03),
  headboard: mat("linen", "#EDE3D3", 1.0, R),
  rug: mat("linen", "#E3D8CC", 1.0, 0.006),
  wood: mat("wood", "#D9BE98", 0.8, R),
  carcass: mat("wood", "#C4A57D", 0.8, 0.008), // reads through the 3 mm door seams
  seam: mat("wood", "#A88E6C", 0.8, 0.001),
  stone: mat("travertine", "#F2EDE6", 0.5, R),
  sink: mat("travertine", "#C7C2BC", 0.5, 0.002),
  tubInner: mat("travertine", "#D9D2C8", 0.5, 0.02),
  ceramic: mat("travertine", "#FAF7F2", 0.5, R),
  splash: mat("plaster", "#EDE7DF", 0.9, 0.002),
  screen: mat("plaster", "#1A1A1C", 0.25, 0.01), // the only dark object: anchors the value range
  showerGlass: { ...mat("plaster", "#BFDCF2", 1, 0.004), glass: true },
};
export const COL = { wood: "#D9BE98", soft: "#F6EDE0", metal: "#C7B49A", ceramic: "#FAF7F2", pot: "#D9D2C8", leaf: "#7E9B74", shade: "#FFF1DE" } as const;

function makeKit() {
  const blocks: Block[] = [];
  const prims: Prim[] = [];
  const shadows: Footprint[] = [];
  // Deterministic jitter (foliage): the same unit always grows the same plants.
  let seed = 0x2f6b1;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  function piece(px: number, pz: number, rot: Rot = 0, opts: { shadow?: boolean } = {}) {
    const odd = rot % 2 === 1;
    const at = (lx: number, lz: number): [number, number] =>
      rot === 0 ? [px + lx, pz + lz] : rot === 1 ? [px + lz, pz - lx] : rot === 2 ? [px - lx, pz - lz] : [px - lz, pz + lx];
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    let top = 0;
    const grow = (x: number, z: number, hx: number, hz: number, t: number) => {
      x0 = Math.min(x0, x - hx);
      x1 = Math.max(x1, x + hx);
      z0 = Math.min(z0, z - hz);
      z1 = Math.max(z1, z + hz);
      top = Math.max(top, t);
    };
    const p = {
      /** Rounded box: centre (lx, cy, lz), size w (x) × h (y) × d (z). */
      box(lx: number, cy: number, lz: number, w: number, h: number, d: number, m: Mat) {
        const [x, z] = at(lx, lz);
        const ww = odd ? d : w;
        const dd = odd ? w : d;
        blocks.push({ x, z, y: FFL + cy - h / 2, w: ww, d: dd, h, mat: m });
        grow(x, z, ww / 2, dd / 2, cy + h / 2);
        return p;
      },
      /** Round primitive: unit shape scaled (sx, sy, sz); sy runs along `axis`. */
      prim(kind: PrimKind, lx: number, cy: number, lz: number, sx: number, sy: number, sz: number, color: string, axis: Axis = "y") {
        const [x, z] = at(lx, lz);
        const a: Axis = axis === "y" || !odd ? axis : axis === "x" ? "z" : "x";
        const [qx, qz] = odd && a === "y" ? [sz, sx] : [sx, sz];
        prims.push({ kind, x, y: FFL + cy, z, sx: qx, sy, sz: qz, axis: a, color });
        grow(x, z, a === "x" ? sy / 2 : qx, a === "z" ? sy / 2 : qz, cy + (a === "y" ? sy / 2 : qx));
        return p;
      },
      cyl(lx: number, cy: number, lz: number, r: number, h: number, color: string, kind: PrimKind = "cyl", axis: Axis = "y") {
        return p.prim(kind, lx, cy, lz, r, h, r, color, axis);
      },
      done() {
        if (opts.shadow !== false && x1 > x0) shadows.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h: top });
      },
    };
    return p;
  }
  type Piece = ReturnType<typeof piece>;

  /** Sofa 2.20 × 0.85 × 0.78 (armchair: width 0.90, one cushion). */
  function seating(x: number, z: number, rot: Rot, width: number) {
    const p = piece(x, z, rot);
    const armX = width / 2 - 0.11;
    p.box(0, 0.175, 0, width, 0.35, 0.85, F.soft).box(0, 0.55, -0.31, width, 0.45, 0.22, F.soft);
    for (const s of [-1, 1]) p.box(s * armX, 0.42, 0, 0.22, 0.3, 0.85, F.soft);
    // Cushions fill the space between the arms (spec 0.65 m each would sink into the arms).
    const inner = width - 0.44;
    const n = width > 1.5 ? 3 : 1;
    const cw = inner / n - 0.01;
    for (let i = 0; i < n; i++) {
      const cx = -inner / 2 + (i + 0.5) * (inner / n);
      p.box(cx, 0.41, 0.06, cw, 0.14, 0.72, F.softLight); // seat cushion
      p.box(cx, 0.62, -0.22, cw - 0.02, 0.35, 0.14, F.softLight); // back pillow
    }
    p.done();
  }

  const lamp = (p: Piece, lx: number, lz: number, onTop: number) => {
    p.cyl(lx, onTop + 0.125, lz, 0.04, 0.25, COL.ceramic);
    p.prim("shade", lx, onTop + 0.34, lz, 0.12, 0.18, 0.12, COL.shade);
  };

  return {
    blocks,
    prims,
    shadows,
    piece,
    sofa: (x: number, z: number, rot: Rot = 0) => seating(x, z, rot, 2.2),
    armchair: (x: number, z: number, rot: Rot = 0) => seating(x, z, rot, 0.9),

    /** King bed with nightstands and lamps; headboard at local −z. */
    bed(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.14, 0, 1.9, 0.28, 2.1, F.wood)
        .box(0, 0.4, 0, 1.8, 0.25, 2.0, F.soft)
        .box(0, 0.6, -1.05, 2.0, 0.9, 0.1, F.headboard)
        .box(0, 0.54, 0.3, 1.82, 0.1, 1.4, F.softLight);
      for (const s of [-1, 1]) {
        p.box(s * 0.45, 0.58, -0.75, 0.65, 0.14, 0.4, F.softLight);
        p.box(s * 1.275, 0.25, -0.9, 0.45, 0.5, 0.4, F.wood);
        lamp(p, s * 1.275, -0.9, 0.5);
      }
      p.done();
    },

    diningTable(x: number, z: number) {
      const p = piece(x, z);
      p.cyl(0, 0.74, 0, 0.65, 0.04, COL.wood).cyl(0, 0.37, 0, 0.07, 0.7, COL.wood).cyl(0, 0.015, 0, 0.35, 0.03, COL.wood);
      p.done();
    },
    chair(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.45, 0, 0.45, 0.08, 0.45, F.soft).box(0, 0.7, -0.19, 0.45, 0.5, 0.06, F.wood);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.cyl(sx * 0.19, 0.225, sz * 0.19, 0.02, 0.45, COL.wood);
      p.done();
    },

    /** Base run + counter + backsplash + uppers, 0.6 m doors with 3 mm seams. Back at local z −0.30. */
    kitchenRun(x: number, z: number, len: number) {
      const p = piece(x, z, 0);
      const n = Math.max(1, Math.round(len / 0.6));
      const dw = len / n;
      p.box(0, 0.43, -0.02, len, 0.86, 0.56, F.carcass);
      p.box(0, 1.45, -0.135, len, 0.7, 0.33, F.carcass);
      for (let i = 0; i < n; i++) {
        const dx = -len / 2 + (i + 0.5) * dw;
        p.box(dx, 0.46, 0.27, dw - 0.003, 0.78, 0.02, F.wood);
        p.cyl(dx, 0.79, 0.295, 0.008, 0.3, COL.metal, "metal", "x");
        p.box(dx, 1.45, 0.04, dw - 0.003, 0.68, 0.02, F.wood);
        p.cyl(dx, 1.14, 0.06, 0.008, 0.3, COL.metal, "metal", "x");
      }
      p.box(0, 0.88, 0.02, len, 0.04, 0.64, F.stone);
      p.box(0, 1.0, -0.295, len, 0.2, 0.01, F.splash);
      p.done();
    },
    island(x: number, z: number) {
      const p = piece(x, z);
      p.box(0, 0.43, 0, 2.4, 0.86, 0.9, F.wood).box(0, 0.88, 0, 2.5, 0.04, 1.0, F.stone).box(-0.55, 0.902, -0.05, 0.6, 0.004, 0.4, F.sink);
      p.cyl(-0.55, 1.025, -0.33, 0.012, 0.25, COL.metal, "metal");
      p.done();
    },
    stool(x: number, z: number) {
      const p = piece(x, z);
      p.cyl(0, 0.65, 0, 0.18, 0.06, COL.soft).cyl(0, 0.31, 0, 0.04, 0.62, COL.metal, "metal").cyl(0, 0.01, 0, 0.2, 0.02, COL.metal, "metal");
      p.done();
    },

    /** 2.00 × 2.40 × 0.60, three vertical door seams. */
    wardrobe(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 1.2, 0, 2.0, 2.4, 0.6, F.wood);
      for (const sx of [-0.5, 0, 0.5]) p.box(sx, 1.2, 0.299, 0.004, 2.3, 0.004, F.seam);
      for (const sx of [-0.035, 0.035]) p.cyl(sx, 1.1, 0.31, 0.008, 0.4, COL.metal, "metal");
      p.done();
    },

    bathtub(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.275, 0, 1.7, 0.55, 0.75, F.ceramic).box(0, 0.328, 0, 1.55, 0.45, 0.62, F.tubInner);
      p.done();
    },
    shower(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.025, 0, 0.9, 0.05, 0.9, F.stone)
        .box(0, 1.05, 0.445, 0.9, 2.0, 0.01, F.showerGlass)
        .box(-0.445, 1.05, 0, 0.01, 2.0, 0.9, F.showerGlass);
      p.cyl(0.3, 1.9, -0.3, 0.1, 0.01, COL.metal, "metal");
      p.done();
    },
    vanity(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.4, 0, 1.2, 0.8, 0.5, F.wood).box(0, 0.815, 0, 1.22, 0.03, 0.52, F.stone);
      p.cyl(0, 0.774, 0.02, 0.18, 0.12, COL.ceramic).cyl(0, 0.93, -0.2, 0.012, 0.22, COL.metal, "metal");
      p.done();
    },
    toilet(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.2, 0.05, 0.38, 0.4, 0.6, F.ceramic).box(0, 0.4, -0.32, 0.36, 0.45, 0.2, F.ceramic);
      p.done();
    },

    /** Credenza + wall-hung screen; back at local z −0.20. */
    tvWall(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.225, 0, 2.2, 0.45, 0.4, F.wood).box(0, 1.2, -0.17, 1.4, 0.8, 0.04, F.screen);
      p.done();
    },
    coffeeTable(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.4, 0, 1.1, 0.04, 0.6, F.wood).box(0, 0.19, 0, 0.9, 0.38, 0.4, F.stone);
      p.done();
    },
    desk(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.74, 0, 1.2, 0.04, 0.55, F.wood);
      for (const s of [-1, 1]) p.box(s * 0.56, 0.36, 0, 0.04, 0.72, 0.55, F.wood);
      p.done();
    },
    lounger(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot);
      p.box(0, 0.125, 0, 0.7, 0.25, 1.9, F.wood).box(0, 0.29, 0.28, 0.66, 0.08, 1.3, F.soft).box(0, 0.41, -0.7, 0.66, 0.32, 0.45, F.soft);
      p.done();
    },
    bistroTable(x: number, z: number) {
      const p = piece(x, z);
      p.cyl(0, 0.735, 0, 0.4, 0.03, COL.wood).cyl(0, 0.36, 0, 0.04, 0.7, COL.metal, "metal").cyl(0, 0.01, 0, 0.25, 0.02, COL.metal, "metal");
      p.done();
    },

    /** Pot (cone r 0.16 → 0.20, h 0.30) + four irregular icosahedra. */
    plant(x: number, z: number) {
      const p = piece(x, z);
      p.prim("pot", 0, 0.15, 0, 0.2, 0.3, 0.2, COL.pot);
      for (let i = 0; i < 4; i++) {
        const r = 0.18 + 0.1 * rnd();
        const a = (i / 4) * Math.PI * 2 + rnd();
        const off = i === 3 ? 0 : 0.09;
        p.prim("leaf", Math.cos(a) * off, 0.3 + r * 0.85 + (i === 3 ? 0.22 : 0), Math.sin(a) * off, r * (0.85 + 0.3 * rnd()), r * (0.8 + 0.4 * rnd()), r * (0.85 + 0.3 * rnd()), COL.leaf);
      }
      p.done();
    },
    /** 2.60 × 0.012 × 1.80 — flat, so no contact shadow. */
    rug(x: number, z: number, rot: Rot = 0) {
      const p = piece(x, z, rot, { shadow: false });
      p.box(0, 0.006, 0, 2.6, 0.012, 1.8, F.rug);
      p.done();
    },
  };
}

const cache = new Map<string, PlanLayout>();
const FALLBACK_ID = UNITS.find((u) => u.floor === 19 && u.line === "A")?.id ?? UNITS[0]!.id;

/** Memoised — safe to call from render and from useFrame. Falls back to 19A for warm-up. */
export function getPlanLayout(unitId: string | null | undefined): PlanLayout {
  const unit = getUnit(unitId) ?? getUnit(FALLBACK_ID)!;
  let l = cache.get(unit.id);
  if (!l) {
    l = buildLayout(unit);
    cache.set(unit.id, l);
  }
  return l;
}

/** Plan-local → world. */
export function planToWorld(layout: PlanLayout, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(PLAN_ORIGIN.x + x, PLAN_ORIGIN.y + y, PLAN_ORIGIN.z + z + layout.offsetZ);
}

export function roomCenterWorld(layout: PlanLayout, id: RoomId, y: number, out: THREE.Vector3): THREE.Vector3 {
  const r = layout.rooms.find((rm) => rm.id === id);
  if (!r) return planToWorld(layout, 0, y, (layout.T - layout.D) / 2, out);
  return planToWorld(layout, (r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2, out);
}

/**
 * Saved camera pose per room — the eye the fly-in lands on, i.e. where the render was shot
 * from (so the dissolve into the still lines up). Eye height 1.55 m, 55° vertical FOV.
 */
export interface RoomPose {
  eye: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}
export const ROOM_POSE_FOV = 55;

export function roomPose(layout: PlanLayout, id: RoomId, out: RoomPose): RoomPose {
  const r = layout.rooms.find((rm) => rm.id === id);
  if (!r) return out;
  const cx = (r.x0 + r.x1) / 2;
  const w = r.x1 - r.x0;
  switch (id) {
    case "living": // from the kitchen side, diagonally across the lounge to the glass
      planToWorld(layout, r.x1 - w * 0.22, 1.55, r.z0 + (r.z1 - r.z0) * 0.42, out.eye);
      planToWorld(layout, r.x0 + w * 0.3, 1.2, r.z1 + 1.5, out.target);
      break;
    case "terrace": // standing at the door, looking out to sea
      planToWorld(layout, r.x0 + w * 0.3, 1.6, r.z0 + 0.5, out.eye);
      planToWorld(layout, r.x0 + w * 0.22, 1.3, r.z1 + 12, out.target);
      break;
    default: // bedrooms / bath: from the door wall towards the window
      planToWorld(layout, cx + w * 0.18, 1.55, r.z0 + 0.55, out.eye);
      planToWorld(layout, cx - w * 0.12, 1.15, r.z1 + 1.2, out.target);
  }
  out.fov = ROOM_POSE_FOV;
  return out;
}

export function sqmToSf(m2: number): number {
  return m2 * SQM_TO_SF;
}

/** Height an exterior wall drops to when it faces the camera = the window sill. */
export const CUT_H = FFL + DIM.sill;

/**
 * Dollhouse cutaway height for a segment given the camera's xz direction, or null for segments
 * that never move (interior walls, rails). Clamped to the segment's own base and top: a door
 * header collapses onto its head, a window onto its sill, and a sill upstand stays put.
 */
export function cutTarget(seg: WallSeg, camDir: { x: number; y: number }): number | null {
  if (seg.nx === 0 && seg.nz === 0) return null;
  const facing = seg.nx * camDir.x + seg.nz * camDir.y > 0.2;
  const y0 = seg.y0 ?? 0;
  return facing ? THREE.MathUtils.clamp(CUT_H, y0, seg.height) : seg.height;
}
