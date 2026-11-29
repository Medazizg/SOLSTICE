/**
 * SOLSTICE RESIDENCES — unit inventory.
 * 32 floors × 4 lines (A, B, C, D) = 128 residences.
 * Ids are the GLB mesh names 1:1: `unit_L19_A` (floor zero-padded to 2 digits).
 * Generated deterministically (seeded PRNG) so the inventory is stable across reloads/SSR.
 */

export const FLOOR_COUNT = 32;
export const LINES = ["A", "B", "C", "D"] as const;

export type Line = (typeof LINES)[number];
export type UnitStatus = "available" | "reserved" | "sold";
export type Aspect = "bay" | "ocean";
export type UnitId = `unit_L${string}_${Line}`;

export interface Unit {
  id: UnitId;
  floor: number;
  line: Line;
  beds: number;
  baths: number;
  sf: number;
  priceEUR: number;
  status: UnitStatus;
  aspect: Aspect;
}

/** Mulberry32 — tiny deterministic PRNG. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Per-line program: A/B face the ocean (south/east), C/D face the bay (north/west). */
const LINE_PROGRAM: Record<Line, { beds: number; baths: number; sf: number; aspect: Aspect }> = {
  A: { beds: 3, baths: 3.5, sf: 2140, aspect: "ocean" },
  B: { beds: 2, baths: 2.5, sf: 1560, aspect: "ocean" },
  C: { beds: 3, baths: 3, sf: 1880, aspect: "bay" },
  D: { beds: 2, baths: 2, sf: 1320, aspect: "bay" },
};

const PENTHOUSE_FROM = 29;

export function unitId(floor: number, line: Line): UnitId {
  return `unit_L${String(floor).padStart(2, "0")}_${line}`;
}

export function parseUnitId(id: string): { floor: number; line: Line } | null {
  const m = /^unit_L(\d{2})_([ABCD])$/.exec(id);
  if (!m || !m[1] || !m[2]) return null;
  return { floor: Number(m[1]), line: m[2] as Line };
}

function buildUnits(): Unit[] {
  const rand = mulberry32(0x5015);
  const out: Unit[] = [];
  for (let floor = 1; floor <= FLOOR_COUNT; floor++) {
    for (const line of LINES) {
      const p = LINE_PROGRAM[line];
      const isPH = floor >= PENTHOUSE_FROM;
      const sf = Math.round((p.sf * (isPH ? 1.22 : 1) + (rand() - 0.5) * 60) / 5) * 5;
      // EUR per SF climbs with height; ocean aspect carries a 9% premium.
      const ppsf = 1180 + floor * 21 + (p.aspect === "ocean" ? 105 : 0) + (isPH ? 420 : 0);
      const priceEUR = Math.round((sf * ppsf) / 5000) * 5000;
      // Upper floors and ocean lines sell first.
      const soldBias = 0.16 + (floor / FLOOR_COUNT) * 0.24 + (p.aspect === "ocean" ? 0.08 : 0);
      const r = rand();
      const status: UnitStatus = r < soldBias ? "sold" : r < soldBias + 0.14 ? "reserved" : "available";
      out.push({
        id: unitId(floor, line),
        floor,
        line,
        beds: p.beds + (isPH ? 1 : 0),
        baths: p.baths + (isPH ? 1 : 0),
        sf,
        priceEUR,
        status,
        aspect: p.aspect,
      });
    }
  }
  return out;
}

export const UNITS: readonly Unit[] = buildUnits();

export const UNIT_BY_ID: ReadonlyMap<string, Unit> = new Map(UNITS.map((u) => [u.id, u]));

export function getUnit(id: string | null | undefined): Unit | undefined {
  return id ? UNIT_BY_ID.get(id) : undefined;
}

/**
 * Units with warm lit windows at dusk (~18%). Deterministic, and independent of
 * sales status so the facade reads as "lived in" rather than as a sales map.
 */
export const LIT_UNIT_IDS: ReadonlySet<string> = (() => {
  const rand = mulberry32(0xf1a3e);
  const set = new Set<string>();
  for (const u of UNITS) if (rand() < 0.18) set.add(u.id);
  return set;
})();

export const INVENTORY_SUMMARY = {
  total: UNITS.length,
  available: UNITS.filter((u) => u.status === "available").length,
  reserved: UNITS.filter((u) => u.status === "reserved").length,
  sold: UNITS.filter((u) => u.status === "sold").length,
  fromPriceEUR: Math.min(...UNITS.filter((u) => u.status === "available").map((u) => u.priceEUR)),
} as const;

export function adjacentUnit(id: string, dFloor: number): Unit | undefined {
  const p = parseUnitId(id);
  if (!p) return undefined;
  const floor = Math.min(FLOOR_COUNT, Math.max(1, p.floor + dFloor));
  return getUnit(unitId(floor, p.line));
}
