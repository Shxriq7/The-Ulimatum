/**
 * Runs against a real Postgres with migrations applied. Skipped unless TEST_DATABASE_URL is set.
 *   TEST_DATABASE_URL=postgresql://... pnpm test
 */
import { describe, expect, it, beforeAll } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("reply pipeline (db)", () => {
  beforeAll(() => {
    Object.assign(process.env, {
      DATABASE_URL: url,
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "x",
      ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      GOOGLE_CLIENT_ID: "x",
      GOOGLE_CLIENT_SECRET: "x",
      ANTHROPIC_API_KEY: "x",
    });
  });

  it("ingests a reply, stops the sequence, classifies, creates opportunity / suppression", async () => {
    const { db, schema } = await import("@/server/db");
    const { ingestInbound, applyClassification } = await import("@/server/modules/replies");
    const { isSuppressed } = await import("@/server/modules/suppression");
    const { eq } = await import("drizzle-orm");
    const d = db();
    const tag = randomUUID().slice(0, 8);

    const [ws] = await d.insert(schema.workspaces).values({ name: "T", slug: `t-${tag}` }).returning();
    const [cl] = await d.insert(schema.clients).values({ workspaceId: ws.id, name: "C" }).returning();
    const [mb] = await d.insert(schema.mailboxes).values({ workspaceId: ws.id, clientId: cl.id, email: `s-${tag}@c.com`, status: "active" }).returning();
    const [camp] = await d.insert(schema.campaigns).values({ workspaceId: ws.id, clientId: cl.id, name: "camp", status: "active", approvedAt: new Date() }).returning();

    async function enroll(email: string, thread: string) {
      const [p] = await d.insert(schema.prospects).values({ workspaceId: ws.id, clientId: cl.id, email, stage: "contacted" }).returning();
      const [e] = await d.insert(schema.enrollments).values({ workspaceId: ws.id, clientId: cl.id, campaignId: camp.id, prospectId: p.id, mailboxId: mb.id, status: "active", currentStep: 1, gmailThreadId: thread, nextSendAt: new Date() }).returning();
      return { p, e };
    }
    const msg = (thread: string, from: string, body: string) => ({
      gmailMessageId: `g-${randomUUID()}`, gmailThreadId: thread, from: `Someone <${from}>`, to: mb.email, subject: "Re: hi", bodyText: body, receivedAt: new Date(), headers: {},
    });

    // Unrelated mail is ignored
    expect(await ingestInbound(mb, msg("unknown-thread", "x@y.com", "hello"))).toBeNull();

    // Interested reply
    const hot = await enroll(`hot-${tag}@p.com`, `th-hot-${tag}`);
    const hotMsgId = await ingestInbound(mb, msg(`th-hot-${tag}`, hot.p.email, "Sounds good, call Tuesday?"));
    expect(hotMsgId).toBeTruthy();
    const e1 = await d.query.enrollments.findFirst({ where: eq(schema.enrollments.id, hot.e.id) });
    expect(e1?.status).toBe("replied");
    expect(e1?.nextSendAt).toBeNull();
    const oppId = await applyClassification(hotMsgId!, { label: "interested", confidence: 0.9, reasoning: "wants call", referral: null, returnDate: null, suggestedReply: "Tuesday works", model: "test" });
    expect(oppId).toBeTruthy();
    expect((await d.query.prospects.findFirst({ where: eq(schema.prospects.id, hot.p.id) }))?.stage).toBe("interested");

    // Unsubscribe reply → suppressed
    const unsub = await enroll(`unsub-${tag}@p.com`, `th-unsub-${tag}`);
    const unsubMsgId = await ingestInbound(mb, msg(`th-unsub-${tag}`, unsub.p.email, "remove me"));
    await applyClassification(unsubMsgId!, { label: "unsubscribe", confidence: 1, reasoning: "asked", referral: null, returnDate: null, suggestedReply: null, model: "test" });
    expect(await isSuppressed(ws.id, cl.id, unsub.p.email)).toBe(true);
    expect((await d.query.prospects.findFirst({ where: eq(schema.prospects.id, unsub.p.id) }))?.stage).toBe("unsubscribed");
  });
});
