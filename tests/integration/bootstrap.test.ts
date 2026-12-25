/** Closed sign-up: only OWNER_EMAIL and invited emails get in. */
import { describe, expect, it, beforeAll } from "vitest";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("bootstrap (db)", () => {
  const owner = `owner-${randomUUID().slice(0, 6)}@x.com`;
  beforeAll(() => {
    Object.assign(process.env, { DATABASE_URL: url, OWNER_EMAIL: owner.toUpperCase() });
  });

  it("lets the owner and invitees in, keeps strangers out", async () => {
    const { db, schema } = await import("@/server/db");
    const { canSignIn, onSignedIn, homeFor } = await import("@/server/auth/bootstrap");
    const { eq } = await import("drizzle-orm");
    const { default: postgres } = await import("postgres");
    const sql = postgres(url!, { max: 1 });
    const mkUser = async (email: string) => (await sql`insert into auth.users (email) values (${email}) returning id`)[0].id as string;

    expect(await canSignIn("stranger@evil.com")).toBe(false);
    expect(await canSignIn(owner)).toBe(true);

    const ownerId = await mkUser(owner);
    await onSignedIn({ id: ownerId, email: owner });
    expect(await homeFor(ownerId)).toBe("/ops");
    const [m] = await db().select().from(schema.workspaceMembers).where(eq(schema.workspaceMembers.userId, ownerId));
    expect(m.role).toBe("owner");

    const [cl] = await db().insert(schema.clients).values({ workspaceId: m.workspaceId, name: "C" }).returning();
    const guest = `guest-${randomUUID().slice(0, 6)}@client.com`;
    await db().insert(schema.invites).values({ workspaceId: m.workspaceId, clientId: cl.id, email: guest });
    expect(await canSignIn(guest)).toBe(true);
    const guestId = await mkUser(guest);
    await onSignedIn({ id: guestId, email: guest });
    expect(await homeFor(guestId)).toBe("/portal");

    const nobodyId = await mkUser(`n-${randomUUID().slice(0, 6)}@x.com`);
    expect(await homeFor(nobodyId)).toBe("/login?error=no_access");
    await sql.end();
  });
});
