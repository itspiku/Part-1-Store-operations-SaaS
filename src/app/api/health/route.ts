import { sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await systemDb().execute(sql`select 1`);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Health check failed", error);
    return Response.json({ ok: false }, { status: 503 });
  }
}
