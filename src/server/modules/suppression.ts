import "server-only";
import { and, eq, isNull, or } from "drizzle-orm";
import { db, schema } from "@/server/db";

export async function isSuppressed(workspaceId: string, clientId: string, email: string) {
  const addr = email.toLowerCase();
  const domain = addr.split("@")[1] ?? "";
  const s = schema.suppressions;
  const rows = await db()
    .select({ id: s.id })
    .from(s)
    .where(
      and(
        eq(s.workspaceId, workspaceId),
        or(isNull(s.clientId), eq(s.clientId, clientId)),
        or(eq(s.email, addr), eq(s.domain, domain)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function suppress(input: typeof schema.suppressions.$inferInsert) {
  await db().insert(schema.suppressions).values({ ...input, email: input.email?.toLowerCase() });
}
