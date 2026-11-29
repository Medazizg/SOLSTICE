/**
 * POST /api/appointment on Cloudflare Pages (Pages Functions, Workers runtime).
 * Same logic and response shape as the Next route: both call src/lib/appointment.ts.
 *
 * Bindings (Pages project → Settings → Variables and Secrets / Bindings):
 *   BOOKING_WEBHOOK_URL  where valid requests are forwarded (unset → 503 not_configured)
 *   RATE_LIMIT_KV        optional KV namespace: shares the per-IP limit across isolates.
 *                        Without it the limit is kept in memory per isolate (best effort).
 */
import { type KVLike, handleAppointment, kvLimiter, memoryLimiter } from "../../src/lib/appointment";

interface Env {
  BOOKING_WEBHOOK_URL?: string;
  RATE_LIMIT_KV?: KVLike;
}

const memory = memoryLimiter();

export const onRequestPost = ({ request, env }: { request: Request; env: Env }): Promise<Response> =>
  handleAppointment(request, {
    webhookUrl: env.BOOKING_WEBHOOK_URL,
    ip: request.headers.get("cf-connecting-ip") ?? "unknown",
    limiter: env.RATE_LIMIT_KV ? kvLimiter(env.RATE_LIMIT_KV) : memory,
  });
