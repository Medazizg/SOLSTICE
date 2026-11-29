/**
 * /availability — the non-3D view of the inventory. Built for search engines, screen readers,
 * low-power devices and sharing a filtered list.
 *
 * Static on every host: filtering, sorting and pagination run in the browser (AvailabilityView),
 * with the active filter in the query string. Filtering logic is shared with the in-experience
 * panel (lib/availability.ts). Links to "/" are plain <a> on purpose: the 3D app holds
 * module-level state (store, clock), so it must boot from a fresh document.
 */
import type { Metadata } from "next";
import { PRICES_PUBLISHED } from "@/data/pricing";
import { INVENTORY_SUMMARY, UNITS } from "@/data/units";
import { formatEUR } from "@/lib/format";
import { DEFAULT_FILTER, filterUnits, unitLabel } from "@/lib/availability";
import { AvailabilityView } from "./AvailabilityView";

export const metadata: Metadata = {
  title: "Availability — Solstice Residences",
  description: PRICES_PUBLISHED
    ? `All 128 residences at Solstice Residences: ${INVENTORY_SUMMARY.available} available from ${formatEUR(INVENTORY_SUMMARY.fromPriceEUR)}. Filter by bedrooms, ocean or bay aspect, price and status.`
    : "All 128 residences at Solstice Residences, one to four bedrooms over 32 floors. Filter by bedrooms, ocean or bay aspect and status.",
  alternates: { canonical: "/availability" },
};

export default function AvailabilityPage() {
  // Structured data: the whole inventory as an ItemList of residences (offers only for unsold
  // units, and only once prices are published). Independent of the visitor's filter.
  const all = filterUnits(DEFAULT_FILTER, UNITS);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Solstice Residences — availability",
    numberOfItems: all.length,
    itemListElement: all.map((u, i) => ({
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
      <AvailabilityView />
    </main>
  );
}
