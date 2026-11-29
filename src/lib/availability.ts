/**
 * Availability filtering — pure, framework-free. Shared by the in-experience panel (client)
 * and the /availability fallback route (server, works with JavaScript disabled), so both
 * surfaces always agree on what a filter means.
 */
import { PRICES_PUBLISHED } from "@/data/pricing";
import { type Aspect, UNITS, type Unit, type UnitStatus } from "@/data/units";

export type SortKey = "floor-desc" | "floor-asc" | "price-asc" | "price-desc";

export interface UnitFilter {
  beds: number | null;
  aspect: Aspect | null;
  minPrice: number;
  maxPrice: number;
  status: UnitStatus[];
  sort: SortKey;
}

const STEP = 100_000;
export const PRICE_BOUNDS = {
  min: Math.floor(Math.min(...UNITS.map((u) => u.priceEUR)) / STEP) * STEP,
  max: Math.ceil(Math.max(...UNITS.map((u) => u.priceEUR)) / STEP) * STEP,
  step: STEP,
} as const;

export const BED_OPTIONS: readonly number[] = [...new Set(UNITS.map((u) => u.beds))].sort((a, b) => a - b);
export const STATUS_OPTIONS: readonly UnitStatus[] = ["available", "reserved", "sold"];
export const ASPECT_OPTIONS: readonly Aspect[] = ["ocean", "bay"];
/** Price filtering and sorting only exist once real prices are published (data/pricing.ts). */
export const PRICE_FILTER_ENABLED = PRICES_PUBLISHED;
export const SORT_OPTIONS: readonly { key: SortKey; label: string }[] = [
  { key: "floor-desc", label: "Highest floor" },
  { key: "floor-asc", label: "Lowest floor" },
  ...(PRICES_PUBLISHED
    ? ([
        { key: "price-asc", label: "Price: low to high" },
        { key: "price-desc", label: "Price: high to low" },
      ] as const)
    : []),
];

export const DEFAULT_FILTER: UnitFilter = {
  beds: null,
  aspect: null,
  minPrice: PRICE_BOUNDS.min,
  maxPrice: PRICE_BOUNDS.max,
  status: [...STATUS_OPTIONS],
  sort: "floor-desc",
};

const LINE_ORDER = { A: 0, B: 1, C: 2, D: 3 } as const;

export function filterUnits(f: UnitFilter, units: readonly Unit[] = UNITS): Unit[] {
  const status = new Set(f.status);
  const out = units.filter(
    (u) =>
      (f.beds === null || u.beds === f.beds) &&
      (f.aspect === null || u.aspect === f.aspect) &&
      u.priceEUR >= f.minPrice &&
      u.priceEUR <= f.maxPrice &&
      status.has(u.status),
  );
  const byFloor = (a: Unit, b: Unit) => a.floor - b.floor || LINE_ORDER[a.line] - LINE_ORDER[b.line];
  switch (f.sort) {
    case "floor-asc":
      return out.sort(byFloor);
    case "price-asc":
      return out.sort((a, b) => a.priceEUR - b.priceEUR || byFloor(a, b));
    case "price-desc":
      return out.sort((a, b) => b.priceEUR - a.priceEUR || byFloor(a, b));
    default:
      return out.sort((a, b) => -byFloor(a, b));
  }
}

export function isFilterDefault(f: UnitFilter): boolean {
  return (
    f.beds === null &&
    f.aspect === null &&
    f.minPrice <= PRICE_BOUNDS.min &&
    f.maxPrice >= PRICE_BOUNDS.max &&
    f.status.length === STATUS_OPTIONS.length &&
    f.sort === DEFAULT_FILTER.sort
  );
}

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const all = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

/** Query string → filter. Tolerant of junk: anything invalid falls back to the default. */
export function parseFilter(p: Params): UnitFilter {
  const beds = Number(first(p.beds));
  const aspect = first(p.aspect);
  // Unpublished prices: a price range in an old or hand-made URL is ignored, not applied.
  const min = PRICES_PUBLISHED ? Number(first(p.min)) : NaN;
  const max = PRICES_PUBLISHED ? Number(first(p.max)) : NaN;
  const status = all(p.status).filter((s): s is UnitStatus => (STATUS_OPTIONS as string[]).includes(s));
  const sort = first(p.sort);
  const f: UnitFilter = {
    beds: BED_OPTIONS.includes(beds) ? beds : null,
    aspect: aspect === "ocean" || aspect === "bay" ? aspect : null,
    minPrice: Number.isFinite(min) && min > 0 ? Math.max(PRICE_BOUNDS.min, min) : PRICE_BOUNDS.min,
    maxPrice: Number.isFinite(max) && max > 0 ? Math.min(PRICE_BOUNDS.max, max) : PRICE_BOUNDS.max,
    // A submitted form (f=1) with no boxes ticked means "none"; otherwise invalid/absent → "all".
    status: "f" in p || status.length > 0 ? status : [...STATUS_OPTIONS],
    sort: SORT_OPTIONS.some((o) => o.key === sort) ? (sort as SortKey) : DEFAULT_FILTER.sort,
  };
  if (f.minPrice > f.maxPrice) [f.minPrice, f.maxPrice] = [f.maxPrice, f.minPrice];
  return f;
}

export function filterToQuery(f: UnitFilter): string {
  const q = new URLSearchParams();
  if (f.beds !== null) q.set("beds", String(f.beds));
  if (f.aspect) q.set("aspect", f.aspect);
  if (f.minPrice > PRICE_BOUNDS.min) q.set("min", String(f.minPrice));
  if (f.maxPrice < PRICE_BOUNDS.max) q.set("max", String(f.maxPrice));
  if (f.status.length !== STATUS_OPTIONS.length) {
    q.set("f", "1");
    for (const s of f.status) q.append("status", s);
  }
  if (f.sort !== DEFAULT_FILTER.sort) q.set("sort", f.sort);
  return q.toString();
}

export function unitLabel(u: Unit): string {
  return `Residence ${u.floor}${u.line}`;
}
