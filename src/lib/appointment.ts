/**
 * POST /api/appointment — one handler for both deploy targets, on standard Request/Response:
 *   · Node / Vercel      → src/app/api/appointment/route.ts
 *   · Cloudflare Pages   → functions/api/appointment.ts
 *
 *   JSON (the enhanced form)     → JSON: 200 { ok } · 400 bad_request · 422 { errors } · 429 rate_limited
 *                                        · 503 not_configured · 502 upstream
 *   form-encoded (no JavaScript) → 303 to /residences/requested or /residences/request-failed?reason=…
 *
 * Valid requests are forwarded as JSON to the webhook URL (CRM, Zapier/Make, a calendar tool…).
 * Without one the handler reports `not_configured` honestly instead of pretending a request was
 * sent. Nothing personal is logged. Relative imports only: the Pages Function bundles this file.
 */
import { isoDay, validateBooking } from "./booking";

/** Returns true when the request is allowed. */
export interface RateLimiter {
  hit(key: string): Promise<boolean>;
}

export const RATE_LIMIT = { max: 5, windowSec: 600 } as const;

/**
 * Fixed-window counter in memory. Per instance/isolate only, so it is best effort: it stops a
 * single client hammering one instance, not a distributed flood.
 */
export function memoryLimiter(max: number = RATE_LIMIT.max, windowSec: number = RATE_LIMIT.windowSec): RateLimiter {
  const hits = new Map<string, { count: number; reset: number }>();
  return {
    async hit(key) {
      const now = Date.now();
      if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
      const e = hits.get(key);
      if (!e || e.reset <= now) {
        hits.set(key, { count: 1, reset: now + windowSec * 1000 });
        return true;
      }
      e.count += 1;
      return e.count <= max;
    },
  };
}

/** Minimal shape of a Workers KV namespace (no @cloudflare/workers-types dependency). */
export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

/** Fixed-window counter in Workers KV: shared across isolates (KV is eventually consistent). */
export function kvLimiter(kv: KVLike, max: number = RATE_LIMIT.max, windowSec: number = RATE_LIMIT.windowSec): RateLimiter {
  return {
    async hit(key) {
      const k = `rl:${key}:${Math.floor(Date.now() / 1000 / windowSec)}`;
      const count = Number((await kv.get(k)) ?? 0) + 1;
      await kv.put(k, String(count), { expirationTtl: Math.max(60, windowSec) });
      return count <= max;
    },
  };
}

export interface AppointmentOptions {
  webhookUrl: string | undefined;
  /** Client IP, used only as the rate-limit key. */
  ip: string;
  limiter: RateLimiter;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });

const redirect = (req: Request, path: string) =>
  new Response(null, { status: 303, headers: { location: new URL(path, req.url).toString(), "cache-control": "no-store" } });

export async function handleAppointment(req: Request, opts: AppointmentOptions): Promise<Response> {
  const isJson = (req.headers.get("content-type") ?? "").includes("application/json");
  const ok = () => (isJson ? json(200, { ok: true }) : redirect(req, "/residences/requested"));
  const fail = (status: number, error: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
    isJson ? json(status, { ok: false, error, ...extra }, headers) : redirect(req, `/residences/request-failed?reason=${error}`);

  if (!(await opts.limiter.hit(opts.ip))) {
    return fail(429, "rate_limited", {}, { "retry-after": String(RATE_LIMIT.windowSec) });
  }

  let raw: Record<string, unknown>;
  try {
    raw = isJson ? ((await req.json()) as Record<string, unknown>) : Object.fromEntries((await req.formData()).entries());
  } catch {
    return fail(400, "bad_request");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail(400, "bad_request");

  // Honeypot: real visitors never see or fill `company`. Bots get a quiet "success".
  if (typeof raw.company === "string" && raw.company.trim() !== "") return ok();

  const yesterday = isoDay(new Date(Date.now() - 86_400_000));
  const result = validateBooking(raw, yesterday);
  if (!result.ok) return fail(422, "invalid", { errors: result.errors });

  if (!opts.webhookUrl) {
    console.warn("[appointment] BOOKING_WEBHOOK_URL is not set — request not delivered");
    return fail(503, "not_configured");
  }

  try {
    const res = await fetch(opts.webhookUrl, {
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

  return ok();
}
