import "server-only";
import { db, schema } from "@/server/db";

/** Append to the audit log. Never throws (logging must not break business flows). */
export async function logEvent(e: typeof schema.events.$inferInsert) {
  try {
    await db().insert(schema.events).values(e);
  } catch (err) {
    console.error("[events] failed to log", e.type, err);
  }
}
