/**
 * Sales-gallery appointment request: one validator shared by the browser form (instant, inline
 * errors) and the API route (authoritative), so both always agree on what is valid.
 * Pure and framework-free, with relative imports only: the Cloudflare Pages Function bundles it too.
 */
import { UNIT_BY_ID, UNITS } from "../data/units";

export const BEDROOM_CHOICES = [
  { value: "1", label: "1 bed" },
  { value: "2", label: "2 bed" },
  { value: "3", label: "3 bed" },
  { value: "4", label: "4 bed" },
  { value: "unsure", label: "Not sure" },
] as const;

export const PURPOSE_CHOICES = [
  { value: "live", label: "To live in" },
  { value: "invest", label: "To invest" },
  { value: "both", label: "Both" },
] as const;

export const TIME_CHOICES = [
  { value: "morning", label: "Morning" },
  { value: "afternoon", label: "Afternoon" },
  { value: "evening", label: "Evening" },
] as const;

/** Residences a visitor can ask to see (sold ones are left out), highest floor first. */
export const RESIDENCE_CHOICES: readonly { value: string; label: string }[] = UNITS.filter((u) => u.status !== "sold")
  .slice()
  .sort((a, b) => b.floor - a.floor || a.line.localeCompare(b.line))
  .map((u) => ({
    value: u.id,
    label: `Residence ${u.floor}${u.line} · ${u.beds} bed · ${u.aspect === "ocean" ? "Ocean" : "Bay"}${u.status === "reserved" ? " · Reserved" : ""}`,
  }));

export interface BookingRequest {
  name: string;
  email: string;
  phone: string;
  country: string;
  bedrooms: string;
  purpose: string;
  /** Unit id (e.g. unit_L19_A), or "" for no specific residence. */
  residence: string;
  date: string;
  time: string;
  message: string;
  consent: boolean;
}

export type BookingField = keyof BookingRequest;
export type BookingErrors = Partial<Record<BookingField, string>>;
export type BookingResult = { ok: true; data: BookingRequest } | { ok: false; errors: BookingErrors };

/** Order errors are reported (and focused) in: the order the fields appear on the form. */
export const FIELD_ORDER: readonly BookingField[] = ["name", "email", "phone", "country", "bedrooms", "purpose", "residence", "date", "time", "message", "consent"];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9 ()./-]{6,24}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const oneOf = (v: string, choices: readonly { value: string }[]): boolean => v === "" || choices.some((c) => c.value === v);

/** YYYY-MM-DD for a Date, in UTC. */
export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * `earliest` is the first bookable day (YYYY-MM-DD). The server passes yesterday in UTC, so a
 * visitor whose local "today" is still yesterday in UTC (or already tomorrow) is never rejected.
 */
export function validateBooking(input: Record<string, unknown>, earliest: string): BookingResult {
  const data: BookingRequest = {
    name: str(input.name, 120),
    email: str(input.email, 200),
    phone: str(input.phone, 40),
    country: str(input.country, 80),
    bedrooms: str(input.bedrooms, 10),
    purpose: str(input.purpose, 10),
    residence: str(input.residence, 20),
    date: str(input.date, 10),
    time: str(input.time, 10),
    message: str(input.message, 2000),
    consent: input.consent === true || input.consent === "on" || input.consent === "true",
  };
  const errors: BookingErrors = {};

  if (data.name.length < 2) errors.name = "Please enter your full name.";
  if (!data.email) errors.email = "Please enter your email address.";
  else if (!EMAIL_RE.test(data.email)) errors.email = "That email address doesn't look complete — check for a typo.";
  if (data.phone && !PHONE_RE.test(data.phone)) errors.phone = "Use digits only, with your country code, e.g. +34 600 000 000.";
  if (!oneOf(data.bedrooms, BEDROOM_CHOICES)) errors.bedrooms = "Please choose one of the options.";
  if (!oneOf(data.purpose, PURPOSE_CHOICES)) errors.purpose = "Please choose one of the options.";
  if (data.residence) {
    const unit = UNIT_BY_ID.get(data.residence);
    if (!unit) errors.residence = "Please choose a residence from the list.";
    else if (unit.status === "sold") errors.residence = "That residence is no longer available. Choose another, or leave it open.";
  }
  if (!data.date) errors.date = "Please choose a preferred date.";
  else if (!DATE_RE.test(data.date) || Number.isNaN(Date.parse(data.date))) errors.date = "Please choose a valid date.";
  else if (data.date < earliest) errors.date = "Please choose today or a later date.";
  if (!oneOf(data.time, TIME_CHOICES)) errors.time = "Please choose one of the options.";
  if (!data.consent) errors.consent = "Please confirm you agree to the privacy policy.";

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, data };
}
