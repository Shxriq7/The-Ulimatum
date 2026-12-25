/** Guided setup: progress is kept, the chat connection sees it, and clients can't reach each other. */
import { describe, expect, it, beforeAll } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("client onboarding (db)", () => {
  beforeAll(() => {
    Object.assign(process.env, { DATABASE_URL: url, ENCRYPTION_KEY: randomBytes(32).toString("base64") });
  });

  async function setup() {
    const { db, schema } = await import("@/server/db");
    const profile = await import("@/server/modules/profile");
    const [ws] = await db().insert(schema.workspaces).values({ name: "O", slug: `o-${randomUUID().slice(0, 8)}` }).returning();
    const [a, b] = await db().insert(schema.clients).values([{ workspaceId: ws.id, name: "A", offer: { summary: "Old", valueProps: ["Kept"] } }, { workspaceId: ws.id, name: "B", offer: { summary: "B's secret" } }]).returning();
    return { d: db(), schema, ...profile, ws, a: { workspaceId: ws.id, clientId: a.id }, b: { workspaceId: ws.id, clientId: b.id } };
  }

  it("saves valid answers one by one, keeps the rest, and only moves forward", async () => {
    const { a, saveProfile, getProfile } = await setup();
    const errs = await saveProfile(a, { summary: "Kitchens, fitted in 6 weeks", website: "nope", clientId: randomUUID(), status: "churned" }, 2);
    expect(Object.keys(errs)).toEqual(["website"]);
    let p = await getProfile(a);
    expect(p.profile).toMatchObject({ summary: "Kitchens, fitted in 6 weeks", valueProps: ["Kept"], website: "" });
    expect(p.step).toBe(0); // a rejected answer doesn't count as a finished step
    await saveProfile(a, {}, 3);
    await saveProfile(a, {}, 1);
    p = await getProfile(a);
    expect(p.step).toBe(3);
  });

  it("finishes only when the required answers are there, and the chat connection reads them", async () => {
    const { a, saveProfile, completeOnboarding, getProfile } = await setup();
    const { agentContext } = await import("@/server/modules/agent");
    expect(Object.keys(await completeOnboarding(a, "u")).sort()).toEqual(["industries", "markets", "roles", "tone"]);
    expect((await agentContext({ ...a, keyId: "k" })).client.setupComplete).toBe(false);

    await saveProfile(a, { markets: ["UAE"], industries: ["Hotels"], roles: ["Owner"], tone: "Direct", avoid: ["No prices"], proofPoints: ["40 kitchens, since 2016"], doNotContact: ["big.com", "Sara@x.ae"] });
    expect(await completeOnboarding(a, "u")).toEqual({});
    expect((await getProfile(a)).completedAt).toBeInstanceOf(Date);
    const ctx = await agentContext({ ...a, keyId: "k" });
    expect(ctx.client).toMatchObject({ setupComplete: true, offer: { summary: "Old", tone: "Direct", avoid: ["No prices"], proofPoints: ["40 kitchens, since 2016"] }, icp: { markets: ["UAE"] } });
    expect(ctx.doNotContact.sort()).toEqual(["big.com", "sara@x.ae"]);
  });

  it("enforces the do-not-contact list for that client only, and can't undo an unsubscribe", async () => {
    const { a, b, d, schema, saveProfile, listDoNotContact } = await setup();
    const { isSuppressed, suppress } = await import("@/server/modules/suppression");
    await suppress({ ...a, email: "gone@z.com", reason: "unsubscribe" });
    await saveProfile(a, { doNotContact: ["big.com", "p@q.com"] });
    expect(await isSuppressed(a.workspaceId, a.clientId, "anyone@big.com")).toBe(true);
    expect(await isSuppressed(b.workspaceId, b.clientId, "anyone@big.com")).toBe(false);
    expect(await listDoNotContact(a)).not.toContain("gone@z.com");
    await saveProfile(a, { doNotContact: [] });
    expect(await isSuppressed(a.workspaceId, a.clientId, "anyone@big.com")).toBe(false);
    expect(await isSuppressed(a.workspaceId, a.clientId, "gone@z.com")).toBe(true);
    expect((await d.select().from(schema.suppressions)).filter((s) => s.clientId === a.clientId)).toHaveLength(1);
  });

  it("keeps clients apart, in app code and in the database", async () => {
    const { a, b, d, schema, saveProfile, getProfile } = await setup();
    const other = await setup();
    await saveProfile(b, { doNotContact: ["b-customer.com"] });
    await saveProfile(a, { summary: "A's", doNotContact: ["a.com"] });
    expect((await getProfile(b)).profile).toMatchObject({ summary: "B's secret", doNotContact: ["b-customer.com"] });
    // A client id paired with the wrong workspace reaches nothing.
    await expect(getProfile({ workspaceId: other.ws.id, clientId: a.clientId })).rejects.toThrow(/not found/i);
    await expect(saveProfile({ workspaceId: other.ws.id, clientId: a.clientId }, { summary: "x" })).rejects.toThrow(/not found/i);

    // With the client's own login token (Supabase API), RLS shows one client row and allows no writes.
    const { default: postgres } = await import("postgres");
    const sql = postgres(url!, { max: 1 });
    const [{ id: userId }] = await sql`insert into auth.users (email) values (${`u-${randomUUID()}@x.com`}) returning id`;
    await d.insert(schema.clientUsers).values({ ...a, userId });
    const seen = await sql.begin(async (tx) => {
      await tx`grant select, update on public.clients, public.suppressions to authenticated`;
      await tx`set local role authenticated`;
      await tx`select set_config('request.jwt.claim.sub', ${userId}, true)`;
      return {
        clients: (await tx`select id from public.clients`).map((r) => r.id),
        suppressions: (await tx`select id from public.suppressions`).length,
        renamed: (await tx`update public.clients set name = 'hacked' returning id`).length,
      };
    });
    expect(seen).toEqual({ clients: [a.clientId], suppressions: 0, renamed: 0 });
    await sql.end();
  });
});
