/**
 * POST /api/appointment on Node hosts (Vercel, `next start`). The logic lives in
 * lib/appointment.ts, shared with the Cloudflare Pages Function (functions/api/appointment.ts).
 *
 * The `.server.ts` extension is deliberate: next.config.ts only routes it on server builds, so
 * the static export (`npm run build:static`) leaves it out without moving any files.
 */
import { handleAppointment, memoryLimiter } from "@/lib/appointment";

export const dynamic = "force-dynamic";

const limiter = memoryLimiter();

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  return handleAppointment(req, { webhookUrl: process.env.BOOKING_WEBHOOK_URL, ip, limiter });
}
