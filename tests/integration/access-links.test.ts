/** Links an operator sends by hand: single use, expiring, revocable, one client, and no way to grab someone else's access. */
import { describe, expect, it, beforeAll } from "vitest";
import { randomUUID } from "node:crypto";
import type { AuthAdmin } from "@/server/auth/admin";

const url = process.env.TEST_DATABASE_URL;
const PW = "three random words";
const OP = randomUUID();

describe.skipIf(!url)("access links (db)", () => {
  const owner = `owner-${randomUUID().slice(0, 6)}@x.com`;
  beforeAll(() => {
    Object.assign(process.env, { DATABASE_URL: url, OWNER_EMAIL: owner });
  });

  async function setup() {
    const { db, schema } = await import("@/server/db");
    const links = await import("@/server/modules/access-links");
    const orm = await import("drizzle-orm");
    const d = db();
    const [ws] = await d.insert(schema.workspaces).values({ name: "L", slug: `l-${randomUUID().slice(0, 8)}` }).returning();
    const [c, c2] = await d.insert(schema.clients).values([{ workspaceId: ws.id, name: "C" }, { workspaceId: ws.id, name: "C2" }]).returning();
    const passwords = new Map<string, string>();
    const auth: AuthAdmin & { fail?: boolean } = {
      async createUser(email, password) {
        if (this.fail) return { error: "failed" };
        const [u] = (await d.execute(orm.sql`insert into auth.users (email) values (${email}) returning id`)) as unknown as { id: string }[];
        passwords.set(u.id, password);
        return { id: u.id };
      },
      async setPassword(id, password) { passwords.set(id, password); return {}; },
      async deleteUser(id) { await d.execute(orm.sql`delete from auth.users where id = ${id}`); },
    };
    const members = () => d.select().from(schema.clientUsers).where(orm.eq(schema.clientUsers.workspaceId, ws.id));
    const mail = () => `f-${randomUUID().slice(0, 8)}@friend.com`;
    return { d, schema, orm, ws, passwords, auth, members, mail, ...links, scope: { workspaceId: ws.id, clientId: c.id }, scope2: { workspaceId: ws.id, clientId: c2.id } };
  }

  it("creates one login for one client, once", async () => {
    const t = await setup();
    const token = await t.createAccessLink(t.scope, OP);
    // Previews and refreshes don't use it up.
    for (let i = 0; i < 3; i++) expect(await t.readAccessLink(token)).toEqual({ clientName: "C", email: null });
    expect(JSON.stringify(await t.d.select().from(t.schema.accessLinks))).not.toContain(token);

    const results = await Promise.all([t.mail(), t.mail()].map((email) => t.acceptAccessLink(token, { email, password: PW }, t.auth)));
    expect(results.filter((r) => "email" in r)).toHaveLength(1);
    expect(await t.members()).toMatchObject([{ clientId: t.scope.clientId }]);
    expect(await t.readAccessLink(token)).toBeNull();
  });

  it("stops working when cancelled, expired or unknown", async () => {
    const t = await setup();
    const { accessLinks } = t.schema;
    const cancelled = await t.createAccessLink(t.scope, OP);
    const [{ id }] = await t.openAccessLinks(t.scope);
    await t.revokeAccessLink(randomUUID(), id); // another workspace can't cancel it
    expect(await t.readAccessLink(cancelled)).not.toBeNull();
    await t.revokeAccessLink(t.ws.id, id);
    const expired = await t.createAccessLink(t.scope, OP);
    await t.d.update(accessLinks).set({ expiresAt: new Date(Date.now() - 1000) }).where(t.orm.and(t.orm.eq(accessLinks.workspaceId, t.ws.id), t.orm.isNull(accessLinks.revokedAt)));
    for (const token of [cancelled, expired, "nope"]) {
      expect(await t.readAccessLink(token)).toBeNull();
      expect(await t.acceptAccessLink(token, { email: t.mail(), password: PW }, t.auth)).toEqual({ error: expect.stringMatching(/no longer works/) });
    }
    expect(await t.members()).toHaveLength(0);
  });

  it("can't claim the owner's, an existing person's or a teammate's email, and survives mistakes", async () => {
    const t = await setup();
    const existing = t.mail(), teammate = t.mail();
    await t.auth.createUser(existing, "x");
    await t.d.insert(t.schema.invites).values({ workspaceId: t.ws.id, email: teammate, role: "admin" });
    const token = await t.createAccessLink(t.scope, OP);
    for (const email of [owner.toUpperCase(), existing, teammate]) expect(await t.acceptAccessLink(token, { email, password: PW }, t.auth)).toEqual({ error: expect.stringMatching(/already has a login/) });
    expect(await t.acceptAccessLink(token, { email: t.mail(), password: "short" }, t.auth)).toHaveProperty("error");
    t.auth.fail = true;
    expect(await t.acceptAccessLink(token, { email: t.mail(), password: PW }, t.auth)).toHaveProperty("error");
    t.auth.fail = false;
    const email = t.mail();
    expect(await t.acceptAccessLink(token, { email, password: PW }, t.auth)).toEqual({ email });
    expect(await t.hasPortalLogin(email.toUpperCase())).toBe(true);
  });

  it("resets a password for that person only, and removing them frees the email", async () => {
    const t = await setup();
    const email = t.mail();
    await t.acceptAccessLink(await t.createAccessLink(t.scope, OP), { email, password: PW }, t.auth);
    const [{ userId }] = await t.members();
    await expect(t.createAccessLink(t.scope2, OP, userId)).rejects.toThrow(/no access/i);

    const reset = await t.createAccessLink(t.scope, OP, userId);
    expect(await t.acceptAccessLink(reset, { email: "someone@else.com", password: "a brand new one" }, t.auth)).toEqual({ email });
    expect(t.passwords.get(userId)).toBe("a brand new one");

    const stale = await t.createAccessLink(t.scope, OP, userId);
    await t.removePortalUser(t.scope2, userId, OP, t.auth); // wrong client: nothing happens
    expect(await t.members()).toHaveLength(1);
    await t.removePortalUser(t.scope, userId, OP, t.auth);
    expect(await t.members()).toHaveLength(0);
    expect(await t.readAccessLink(stale)).toBeNull();
    expect(await t.acceptAccessLink(await t.createAccessLink(t.scope, OP), { email, password: PW }, t.auth)).toEqual({ email });
  });
});
