/**
 * /availability — the non-3D fallback. A pure Server Component: no client JavaScript is needed
 * to filter, sort or read it (GET form → query params → server render). Built for search
 * engines, screen readers, low-power devices and anyone with JavaScript disabled.
 * Filtering logic is shared with the in-experience panel (lib/availability.ts).
 * Links to "/" are plain <a> on purpose: the 3D app holds module-level state (store, clock),
 * so it must boot from a fresh document, never via client-side navigation.
 */
import type { Metadata } from "next";
import { PRICES_PUBLISHED } from "@/data/pricing";
import { INVENTORY_SUMMARY } from "@/data/units";
import {
  ASPECT_OPTIONS,
  BED_OPTIONS,
  PRICE_BOUNDS,
  PRICE_FILTER_ENABLED,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  filterToQuery,
  filterUnits,
  isFilterDefault,
  parseFilter,
  unitLabel,
} from "@/lib/availability";
import { formatBaths, formatEUR, formatInt, formatPrice } from "@/lib/format";

export const metadata: Metadata = {
  title: "Availability — Solstice Residences",
  description: PRICES_PUBLISHED
    ? `All 128 residences at Solstice Residences: ${INVENTORY_SUMMARY.available} available from ${formatEUR(INVENTORY_SUMMARY.fromPriceEUR)}. Filter by bedrooms, ocean or bay aspect, price and status.`
    : "All 128 residences at Solstice Residences, one to four bedrooms over 32 floors. Filter by bedrooms, ocean or bay aspect and status.",
  alternates: { canonical: "/availability" },
};

const STATUS_TEXT = { available: "Available", reserved: "Reserved", sold: "Sold" } as const;
const STATUS_DOT = { available: "bg-available", reserved: "bg-reserved", sold: "bg-sold" } as const;

const priceSteps = (() => {
  const out: number[] = [];
  for (let v = PRICE_BOUNDS.min; v <= PRICE_BOUNDS.max; v += 250_000) out.push(v);
  if (out[out.length - 1] !== PRICE_BOUNDS.max) out.push(PRICE_BOUNDS.max);
  return out;
})();

export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Static export (build:static) has no request to read: render the unfiltered list.
  const filter = parseFilter(process.env.STATIC_EXPORT ? {} : await searchParams);
  const results = filterUnits(filter);
  const query = filterToQuery(filter);

  // Structured data: the inventory as an ItemList of residences with offers (unsold only).
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Solstice Residences — availability",
    numberOfItems: results.length,
    itemListElement: results.map((u, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "Apartment",
        name: unitLabel(u),
        numberOfRooms: u.beds,
        numberOfBedrooms: u.beds,
        numberOfBathroomsTotal: u.baths,
        floorSize: { "@type": "QuantitativeValue", value: u.sf, unitCode: "FTK" },
        floorLevel: String(u.floor),
        ...(u.status === "sold" || !PRICES_PUBLISHED
          ? {}
          : { offers: { "@type": "Offer", price: u.priceEUR, priceCurrency: "EUR", availability: u.status === "available" ? "https://schema.org/InStock" : "https://schema.org/LimitedAvailability" } }),
      },
    })),
  };

  return (
    <main className="min-h-screen bg-ink px-5 py-10 text-bone sm:px-12 sm:py-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <header className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-6">
        <div>
          <a href="/" className="font-display text-2xl font-light tracking-[0.3em] text-bone">
            SOLSTICE
          </a>
          <p className="label mt-1 text-mist">Residences</p>
          <h1 className="mt-8 font-display text-5xl font-light leading-none sm:text-6xl">Availability</h1>
          <p className="mt-4 max-w-xl text-[15px] font-light leading-relaxed text-bone/70">
            {INVENTORY_SUMMARY.total} residences over 32 floors. {INVENTORY_SUMMARY.available} available, {INVENTORY_SUMMARY.reserved} reserved,{" "}
            {INVENTORY_SUMMARY.sold} sold. {PRICES_PUBLISHED ? `Prices from ${formatEUR(INVENTORY_SUMMARY.fromPriceEUR)}.` : "Prices on request."}
          </p>
        </div>
        <a href={`/${query ? `?${query}` : ""}`} className="label border border-brass/60 px-5 py-3 text-brass">
          Open the 3D experience
        </a>
      </header>

      {/* GET form: filtering works with JavaScript disabled. */}
      <form method="get" action="/availability" className="mx-auto mt-10 grid max-w-6xl gap-5 border-y border-bone/10 py-6 sm:grid-cols-2 lg:grid-cols-[repeat(5,auto)_1fr] lg:items-end">
        <input type="hidden" name="f" value="1" />
        <Field label="Bedrooms" htmlFor="beds">
          <select id="beds" name="beds" defaultValue={filter.beds ?? ""} className={selectCls}>
            <option value="">Any</option>
            {BED_OPTIONS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Aspect" htmlFor="aspect">
          <select id="aspect" name="aspect" defaultValue={filter.aspect ?? ""} className={selectCls}>
            <option value="">Any</option>
            {ASPECT_OPTIONS.map((a) => (
              <option key={a} value={a}>
                {a === "ocean" ? "Ocean" : "Bay"}
              </option>
            ))}
          </select>
        </Field>
        {PRICE_FILTER_ENABLED && (
        <>
        <Field label="Min price" htmlFor="min">
          <select id="min" name="min" defaultValue={filter.minPrice} className={selectCls}>
            {priceSteps.map((v) => (
              <option key={v} value={v}>
                {formatEUR(v)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Max price" htmlFor="max">
          <select id="max" name="max" defaultValue={filter.maxPrice} className={selectCls}>
            {priceSteps.map((v) => (
              <option key={v} value={v}>
                {formatEUR(v)}
              </option>
            ))}
          </select>
        </Field>
        </>
        )}
        <Field label="Sort" htmlFor="sort">
          <select id="sort" name="sort" defaultValue={filter.sort} className={selectCls}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="flex flex-wrap items-center gap-4 lg:justify-end">
          <legend className="label mb-2 text-mist lg:sr-only">Status</legend>
          {STATUS_OPTIONS.map((s) => (
            <label key={s} className="label flex items-center gap-2 text-bone/80">
              <input type="checkbox" name="status" value={s} defaultChecked={filter.status.includes(s)} className="accent-[#C9A227]" />
              {STATUS_TEXT[s]}
            </label>
          ))}
          <button type="submit" className="label border border-brass/60 px-5 py-2.5 text-brass">
            Apply
          </button>
          {!isFilterDefault(filter) && (
            <a href="/availability" className="label text-mist underline underline-offset-4">
              Reset
            </a>
          )}
        </fieldset>
      </form>

      <div className="mx-auto mt-8 max-w-6xl overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-left">
          <caption className="label pb-4 text-left text-mist" aria-live="polite">
            {results.length} of {INVENTORY_SUMMARY.total} residences
          </caption>
          <thead>
            <tr className="border-b border-bone/15">
              {["Residence", "Level", "Bedrooms", "Baths", "Interior", "Aspect", "Price", "Status", ""].map((h) => (
                <th key={h || "action"} scope="col" className="label py-3 pr-4 font-normal text-mist">
                  {h || <span className="sr-only">Action</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results.map((u) => {
              const sold = u.status === "sold";
              return (
                <tr key={u.id} id={u.id} aria-disabled={sold || undefined} className={`border-b border-bone/5 ${sold ? "opacity-40" : ""}`}>
                  <th scope="row" className="py-4 pr-4 font-display text-2xl font-light">
                    {u.floor}
                    <span className="italic text-brass">{u.line}</span>
                  </th>
                  <td className="py-4 pr-4 text-[14px] font-light">{u.floor}</td>
                  <td className="py-4 pr-4 text-[14px] font-light">{u.beds}</td>
                  <td className="py-4 pr-4 text-[14px] font-light">{formatBaths(u.baths)}</td>
                  <td className="py-4 pr-4 text-[14px] font-light tabular-nums">{formatInt(u.sf)} sf</td>
                  <td className="py-4 pr-4 text-[14px] font-light">{u.aspect === "ocean" ? "Ocean" : "Bay"}</td>
                  <td className="py-4 pr-4 font-display text-lg font-light tabular-nums">{sold ? "—" : formatPrice(u.priceEUR)}</td>
                  <td className="py-4 pr-4">
                    <span className="label flex items-center gap-2 text-bone/80">
                      <span aria-hidden className={`inline-block h-1.5 w-1.5 rounded-full ${STATUS_DOT[u.status]}`} />
                      {STATUS_TEXT[u.status]}
                    </span>
                  </td>
                  <td className="py-4 text-right">
                    {sold ? (
                      <span className="label text-mist">Unavailable</span>
                    ) : (
                      <a href={`/?unit=${u.id}`} className="label text-brass underline-offset-4 hover:underline" aria-label={`View ${unitLabel(u)} in 3D`}>
                        View in 3D →
                      </a>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {results.length === 0 && (
          <p className="py-16 text-center font-display text-2xl italic text-bone/70">
            No residences match these filters. <a href="/availability" className="text-brass not-italic">Reset</a>
          </p>
        )}
      </div>
    </main>
  );
}

const selectCls = "w-full border border-bone/15 bg-ink px-3 py-2.5 text-[14px] text-bone";

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={htmlFor} className="label text-mist">
        {label}
      </label>
      {children}
    </div>
  );
}
