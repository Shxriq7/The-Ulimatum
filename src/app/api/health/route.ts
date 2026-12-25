import type { NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { config } from "@/lib/env";

/** Liveness. `?deep=1` also checks the database (for uptime monitors); 503 if it can't be reached. */
export async function GET(req: NextRequest) {
  const base = { service: "the-ultimatum", time: new Date().toISOString(), sending: config.sendingEnabled() ? "live" : "dry-run" };
  if (req.nextUrl.searchParams.get("deep") !== "1") return Response.json({ ok: true, ...base });
  try {
    const { db } = await import("@/server/db");
    const started = Date.now();
    await db().execute(sql`select 1`);
    return Response.json({ ok: true, ...base, db: { ok: true, ms: Date.now() - started } });
  } catch (err) {
    const name = err instanceof Error ? err.name : "Error";
    return Response.json({ ok: false, ...base, db: { ok: false, error: name } }, { status: 503 });
  }
}
