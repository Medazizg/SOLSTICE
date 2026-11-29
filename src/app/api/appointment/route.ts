/**
 * POST /api/appointment — sales-gallery appointment requests.
 *
 *   JSON (the enhanced form)     → JSON: 200 { ok } · 422 { errors } · 503 not_configured · 502 upstream
 *   form-encoded (no JavaScript) → 303 to /residences/requested or /residences/request-failed
 *
 * Valid requests are forwarded as JSON to BOOKING_WEBHOOK_URL (CRM, Zapier/Make, a calendar tool…).
 * Without that variable the route reports `not_configured` honestly instead of pretending a
 * request was sent. Nothing personal is logged.
 */
import { NextResponse } from "next/server";
import { isoDay, validateBooking } from "@/lib/booking";

export const dynamic = "force-dynamic";

const redirect = (req: Request, path: string) => NextResponse.redirect(new URL(path, req.url), 303);

export async function POST(req: Request) {
  const isJson = (req.headers.get("content-type") ?? "").includes("application/json");
  const fail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
    isJson ? NextResponse.json({ ok: false, error, ...extra }, { status }) : redirect(req, `/residences/request-failed?reason=${error}`);

  let raw: Record<string, unknown>;
  try {
    raw = isJson ? ((await req.json()) as Record<string, unknown>) : Object.fromEntries((await req.formData()).entries());
  } catch {
    return fail(400, "bad_request");
  }
  if (!raw || typeof raw !== "object") return fail(400, "bad_request");

  // Honeypot: real visitors never see or fill `company`. Bots get a quiet "success".
  if (typeof raw.company === "string" && raw.company.trim() !== "") {
    return isJson ? NextResponse.json({ ok: true }) : redirect(req, "/residences/requested");
  }

  const yesterday = isoDay(new Date(Date.now() - 86_400_000));
  const result = validateBooking(raw, yesterday);
  if (!result.ok) return fail(422, "invalid", { errors: result.errors });

  const hook = process.env.BOOKING_WEBHOOK_URL;
  if (!hook) {
    console.warn("[appointment] BOOKING_WEBHOOK_URL is not set — request not delivered");
    return fail(503, "not_configured");
  }

  try {
    const res = await fetch(hook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "sales_gallery_appointment", submittedAt: new Date().toISOString(), ...result.data }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`webhook responded ${res.status}`);
  } catch (err) {
    console.error("[appointment] delivery failed:", err instanceof Error ? err.message : "unknown error");
    return fail(502, "upstream");
  }

  return isJson ? NextResponse.json({ ok: true }) : redirect(req, "/residences/requested");
}
