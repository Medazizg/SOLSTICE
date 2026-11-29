/**
 * The unit prices in data/units.ts are GENERATED demo values, not a published price list.
 * Until the developer releases real prices, keep this false: every price then reads
 * PRICE_PLACEHOLDER ("On request"), and price filters, price sorting and price structured data
 * are hidden. The flat marketing pages use explicit {{price}} tokens (<Ph>) instead.
 * Flip to true only once data/units.ts carries the real list.
 */
export const PRICES_PUBLISHED = false;
export const PRICE_PLACEHOLDER = "On request";
