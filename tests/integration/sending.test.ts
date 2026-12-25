/** Send pipeline against real Postgres with Gmail mocked. Skipped unless TEST_DATABASE_URL is set. */
import { describe, expect, it, beforeAll, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;

const sendEmail = vi.fn(async () => ({ gmailMessageId: `g-${randomUUID()}`, gmailThreadId: "thread-1", rfcMessageId: "<m1@mail>" }));
vi.mock("@/server/integrations/gmail/client", () => ({ gmailFor: () => ({}), sendEmail }));
vi.mock("@/server/modules/schedule", async (orig) => ({ ...(await orig<object>()), isInSendWindow: () => true }));

describe.skipIf(!url)("send pipeline (db)", () => {
  beforeAll(() => {
    Object.assign(process.env, {
      DATABASE_URL: url, NEXT_PUBLIC_SUPABASE_URL: "http://localhost", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "x",
      ENCRYPTION_KEY: randomBytes(32).toString("base64"), GOOGLE_CLIENT_ID: "x", GOOGLE_CLIENT_SECRET: "x", ANTHROPIC_API_KEY: "x",
      SENDING_ENABLED: "true",
    });
  });

  it("sends an approved draft once, schedules the follow-up, and refuses a double send", async () => {
    const { db, schema } = await import("@/server/db");
    const { sendNextStep } = await import("@/server/modules/sending");
    const { suppress } = await import("@/server/modules/suppression");
    const { eq } = await import("drizzle-orm");
    const d = db();
    const tag = randomUUID().slice(0, 8);

    const [ws] = await d.insert(schema.workspaces).values({ name: "S", slug: `s-${tag}` }).returning();
    const [cl] = await d.insert(schema.clients).values({ workspaceId: ws.id, name: "C" }).returning();
    const [mb] = await d.insert(schema.mailboxes).values({ workspaceId: ws.id, clientId: cl.id, email: `snd-${tag}@c.com`, status: "active", encryptedRefreshToken: "v1.x.x.x" }).returning();
    const [camp] = await d.insert(schema.campaigns).values({ workspaceId: ws.id, clientId: cl.id, name: "c", status: "active", approvedAt: new Date() }).returning();
    await d.insert(schema.sequenceSteps).values([
      { workspaceId: ws.id, campaignId: camp.id, stepNumber: 1, delayDays: 0 },
      { workspaceId: ws.id, campaignId: camp.id, stepNumber: 2, delayDays: 3 },
    ]);

    async function setup(email: string) {
      const [p] = await d.insert(schema.prospects).values({ workspaceId: ws.id, clientId: cl.id, email }).returning();
      const [e] = await d.insert(schema.enrollments).values({ workspaceId: ws.id, clientId: cl.id, campaignId: camp.id, prospectId: p.id, mailboxId: mb.id, status: "active", nextSendAt: new Date() }).returning();
      await d.insert(schema.messages).values({ workspaceId: ws.id, clientId: cl.id, enrollmentId: e.id, prospectId: p.id, direction: "outbound", status: "approved", subject: "Hi", bodyText: "Hello", idempotencyKey: `${e.id}:1`, stepNumber: 1 });
      return { p, e };
    }

    const a = await setup(`a-${tag}@p.com`);
    expect((await sendNextStep(a.e.id)).status).toBe("sent");
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const e = await d.query.enrollments.findFirst({ where: eq(schema.enrollments.id, a.e.id) });
    expect(e?.currentStep).toBe(1);
    expect(e?.gmailThreadId).toBe("thread-1");
    expect(e!.nextSendAt!.getTime()).toBeGreaterThan(Date.now() + 2.9 * 86_400_000);
    expect((await d.query.prospects.findFirst({ where: eq(schema.prospects.id, a.p.id) }))?.stage).toBe("contacted");

    // Step 2 has no draft yet → deferred, not sent
    expect((await sendNextStep(a.e.id)).status).toBe("deferred");
    expect(sendEmail).toHaveBeenCalledTimes(1);

    // Suppressed prospect is never sent
    const b = await setup(`b-${tag}@p.com`);
    await suppress({ workspaceId: ws.id, email: b.p.email, reason: "manual" });
    expect(await sendNextStep(b.e.id)).toMatchObject({ status: "skipped", reason: "suppressed" });

    // Gmail error → "uncertain", never retried
    const c = await setup(`c-${tag}@p.com`);
    sendEmail.mockRejectedValueOnce(new Error("socket hang up"));
    expect((await sendNextStep(c.e.id)).status).toBe("uncertain");
    await d.update(schema.enrollments).set({ currentStep: 0 }).where(eq(schema.enrollments.id, c.e.id));
    expect(await sendNextStep(c.e.id)).toMatchObject({ status: "skipped", reason: "already uncertain" });
  });
});
