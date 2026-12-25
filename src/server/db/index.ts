import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { config } from "@/lib/env";

/**
 * Server-side DB handle. Connects as the Postgres role in DATABASE_URL, which BYPASSES RLS.
 * Rule: every query in app code must filter by workspace_id (use helpers in src/server/auth/session.ts).
 * RLS is the safety net for anything that talks to Supabase directly with a user JWT.
 */
type DB = ReturnType<typeof drizzle<typeof schema>>;
const globalForDb = globalThis as unknown as { db?: DB };

export function db(): DB {
  if (!globalForDb.db) {
    // prepare:false is required for Supabase's transaction pooler (port 6543).
    const client = postgres(config.databaseUrl(), { prepare: false, max: 5 });
    globalForDb.db = drizzle(client, { schema, casing: "snake_case" });
  }
  return globalForDb.db;
}

export { schema };
