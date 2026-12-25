/** Import → enroll → AI prep (mocked) → approve → launch → send, against real Postgres. */
import { describe, expect, it, beforeAll, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;

vi.mock("@/server/integrations/ai/draft", () => ({
  researchAndDraft: vi.fn(async (input: { steps: { stepNumber: number }[]; prospect: { firstName?: string } }) => ({
    model: "claude-haiku-5-5",
    usage: { input_tokens: 4000, output_tokens: 2500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, server_tool_use: { web_search_requests: 0 } },
    research: { summary: "Runs 3 clinics in Dubai.", personalizationHooks: ["opened JLT branch"], sources: [{ url: "https://example.com", note: "site" }], fitScore: 8, fitReason: "ICP match" },
    emails: input.steps.map((s) => ({ step: s.stepNumber, subject: "quick question", body: `Hi ${input.prospect.firstName}, step ${s.stepNumber}` })),
  })),
}));
vi.mock("@/server/integrations/web/site-text", () => ({ fetchSiteText: vi.fn(async () => [{ url: "https://clinic.ae/", text: "Clinic" }]) }));
const sendEmail = vi.fn(async () => ({ gmailMessageId: `g-${randomUUID()}`, gmailThreadId: `t-${randomUUID()}`, rfcMessageId: "<x@mail>" }));
vi.mock("@/server/integrations/gmail/client", () => ({ gmailFor: () => ({}), sendEmail }));
vi.mock("@/server/modules/schedule", async (orig) => ({ ...(await orig<object>()), isInSendWindow: () => true }));

describe.skipIf(!url)("campaign flow (db)", () => {
  beforeAll(() => {
    Object.assign(process.env, { DATABASE_URL: url, ENCRYPTION_KEY: randomBytes(32).toString("base64"), ANTHROPIC_API_KEY: "x", SENDING_ENABLED: "true" });
  });

  it("goes from CSV to a sent first email with saved research and follow-up drafts", async () => {
    const { db, schema } = await import("@/server/db");
    const { importProspects } = await import("@/server/modules/prospects");
    const { enrollProspects, enrollmentsNeedingPrep, prepEnrollment, approveAllDrafts, launchCampaign } = await import("@/server/modules/campaigns");
    const { sendNextStep } = await import("@/server/modules/sending");
    const { eq } = await import("drizzle-orm");
    const d = db();
    const tag = randomUUID().slice(0, 8);

    const [ws] = await d.insert(schema.workspaces).values({ name: "F", slug: `f-${tag}` }).returning();
    const [cl] = await d.insert(schema.clients).values({ workspaceId: ws.id, name: "Friend Co" }).returning();
    await d.insert(schema.mailboxes).values({ workspaceId: ws.id, clientId: cl.id, email: `out-${tag}@friend.co`, status: "warming", encryptedRefreshToken: "v1.x.x.x", signatureHtml: "Ahmed\nFriend Co" });

    const r = await importProspects(ws.id, cl.id, `email,first name,company,website\nsara-${tag}@clinic.ae,Sara,Clinic,clinic.ae\nsara-${tag}@clinic.ae,Dup,Clinic,clinic.ae\nnot-an-email,X,Y,z.com`);
    expect(r).toMatchObject({ imported: 1, duplicates: 1, invalid: 1 });

    const [camp] = await d.insert(schema.campaigns).values({ workspaceId: ws.id, clientId: cl.id, name: "Jan" }).returning();
    await d.insert(schema.sequenceSteps).values([1, 2, 3].map((n) => ({ workspaceId: ws.id, campaignId: camp.id, stepNumber: n, delayDays: n === 1 ? 0 : 3 })));

    expect(await enrollProspects(ws.id, camp.id)).toBe(1);
    expect(await enrollProspects(ws.id, camp.id)).toBe(0); // idempotent

    const todo = await enrollmentsNeedingPrep(camp.id);
    await prepEnrollment(todo[0].id);
    const drafts = await d.select().from(schema.messages).where(eq(schema.messages.enrollmentId, todo[0].id));
    expect(drafts).toHaveLength(3);
    expect(drafts.find((m) => m.stepNumber === 2)?.subject).toBe("Re: quick question");

    // Launch before approval starts nobody
    expect(await launchCampaign(ws.id, camp.id, ws.id)).toBe(0);
    expect(await approveAllDrafts(ws.id, camp.id)).toBe(3);
    // Re-drafting must not overwrite approved drafts
    await prepEnrollment(todo[0].id);
    expect((await d.select().from(schema.messages).where(eq(schema.messages.enrollmentId, todo[0].id))).every((m) => m.status === "approved")).toBe(true);

    await d.update(schema.enrollments).set({ status: "pending" }).where(eq(schema.enrollments.id, todo[0].id));
    expect(await launchCampaign(ws.id, camp.id, ws.id)).toBe(1);

    expect((await sendNextStep(todo[0].id)).status).toBe("sent");
    const sentCall = sendEmail.mock.calls.at(-1) as unknown as [unknown, { text: string }];
    expect(sentCall[1].text).toContain("Friend Co"); // signature appended
    const prospect = await d.query.prospects.findFirst({ where: eq(schema.prospects.email, `sara-${tag}@clinic.ae`) });
    expect(prospect?.research?.fitScore).toBe(8);
    expect(prospect?.stage).toBe("contacted");
  });

  it("works with no Claude key: emails come from the CSV, and the spend cap blocks paid calls", async () => {
    const { db, schema } = await import("@/server/db");
    const { importProspects } = await import("@/server/modules/prospects");
    const { enrollProspects, enrollmentsNeedingPrep, prepEnrollment } = await import("@/server/modules/campaigns");
    const { monthSpendUsd } = await import("@/server/modules/ai-usage");
    const { eq } = await import("drizzle-orm");
    const d = db();
    const tag = randomUUID().slice(0, 8);
    const [ws] = await d.insert(schema.workspaces).values({ name: "G", slug: `g-${tag}` }).returning();
    const [cl] = await d.insert(schema.clients).values({ workspaceId: ws.id, name: "Friend 2" }).returning();
    const [camp] = await d.insert(schema.campaigns).values({ workspaceId: ws.id, clientId: cl.id, name: "NoAI" }).returning();
    await d.insert(schema.sequenceSteps).values([1, 2].map((n) => ({ workspaceId: ws.id, campaignId: camp.id, stepNumber: n, delayDays: n === 1 ? 0 : 3 })));

    // Contacts first, emails later via re-import.
    await importProspects(ws.id, cl.id, `email,first name\nomar-${tag}@shop.ae,Omar\nlina-${tag}@shop.ae,Lina`);
    const r = await importProspects(ws.id, cl.id, `email,subject1,body1,body2\nomar-${tag}@shop.ae,hello omar,First email,Follow up`);
    expect(r).toMatchObject({ updated: 1, imported: 0 });

    const prev = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      await enrollProspects(ws.id, camp.id);
      const todo = await enrollmentsNeedingPrep(camp.id);
      const results = await Promise.all(todo.map((t) => prepEnrollment(t.id)));
      expect(results.filter(Boolean)).toHaveLength(1);
      const msgs = await d.select().from(schema.messages).where(eq(schema.messages.clientId, cl.id));
      expect(msgs.map((m) => [m.stepNumber, m.subject, m.bodyText]).sort()).toEqual([[1, "hello omar", "First email"], [2, "Re: hello omar", "Follow up"]]);
      const failed = await d.select().from(schema.enrollments).where(eq(schema.enrollments.prepStatus, "error"));
      expect(failed.some((f) => f.campaignId === camp.id && f.prepError?.startsWith("No written emails"))).toBe(true);
    } finally {
      process.env.ANTHROPIC_API_KEY = prev;
    }

    // With a key but the cap used up, the AI is never called.
    await d.insert(schema.aiUsage).values({ workspaceId: ws.id, clientId: cl.id, purpose: "draft", model: "claude-haiku-5-5", costMicros: 6_000_000 });
    expect(await monthSpendUsd(cl.id)).toBeGreaterThanOrEqual(6);
    const { researchAndDraft } = await import("@/server/integrations/ai/draft");
    const calls = vi.mocked(researchAndDraft).mock.calls.length;
    const lina = (await enrollmentsNeedingPrep(camp.id))[0];
    expect(await prepEnrollment(lina.id)).toBe(false);
    expect(vi.mocked(researchAndDraft).mock.calls.length).toBe(calls);
  });
});
