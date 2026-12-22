import { createHash, timingSafeEqual } from "node:crypto";
import { resetDemo } from "@/server/demo-seed";
import { env } from "@/server/env";

export const maxDuration = 60;

const digest = (value: string) => createHash("sha256").update(value).digest();

export async function GET(request: Request) {
  const { CRON_SECRET, DEMO_PASSWORD } = env();
  if (!CRON_SECRET || !DEMO_PASSWORD) return new Response("Demo is not set up", { status: 503 });
  const sent = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(sent), digest(`Bearer ${CRON_SECRET}`))) return new Response("Not allowed", { status: 401 });
  await resetDemo(DEMO_PASSWORD);
  return Response.json({ reset: true });
}
