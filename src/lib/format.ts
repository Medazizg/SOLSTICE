import { PRICES_PUBLISHED, PRICE_PLACEHOLDER } from "@/data/pricing";

const eur =new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const int = new Intl.NumberFormat("en-IE", { maximumFractionDigits: 0 });

export const formatEUR = (v: number): string => eur.format(Math.round(v));
/** A residence price for display: the real figure once published, the placeholder until then. */
export const formatPrice = (v: number): string => (PRICES_PUBLISHED ? formatEUR(v) : PRICE_PLACEHOLDER);
export const formatInt =(v: number): string => int.format(Math.round(v));
export const formatFloor = (v: number): string => String(Math.round(v)).padStart(2, "0");
export const formatBaths = (v: number): string => (Number.isInteger(v) ? String(v) : v.toFixed(1));
