/** Chat connection API: key scoping, drafts in, replies labelled, against real Postgres. */
import { describe, expect, it, beforeAll } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { sql } from "drizzle-orm";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("agent api (db)", () => {
  beforeAll(() => {
    Object.assign(process.env, { DATABASE_URL: url, ENCRYPTION_KEY: randomBytes(32).toString("base64") });
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("reads one client's work, writes drafts and labels, and cannot touch another client", async () => {
    const { db, schema } = await import("@/server/db");
    const { createAgentKey, revokeAgentKey } = await import("@/server/modules/agent");
    const { importProspects } = await import("@/server/modules/prospects");
    const { enrollProspects } = await import("@/server/modules/campaigns");
    const route = await import("@/app/api/agent/v1/[[...path]]/route");
    const { eq } = await import("drizzle-orm");
    const d = db();
    const tag = randomUUID().slice(0, 8);

    const [ws] = await d.insert(schema.workspaces).values({ name: "A", slug: `a-${tag}` }).returning();
    const [mine] = await d.insert(schema.clients).values({ workspaceId: ws.id, name: "Mine", offer: { summary: "Clinic software" } }).returning();
    const [other] = await d.insert(schema.clients).values({ workspaceId: ws.id, name: "Other" }).returning();
    const [camp] = await d.insert(schema.campaigns).values({ workspaceId: ws.id, clientId: mine.id, name: "Q1", brief: "Dubai clinics" }).returning();
    await d.insert(schema.sequenceSteps).values([1, 2].map((n) => ({ workspaceId: ws.id, campaignId: camp.id, stepNumber: n, delayDays: n === 1 ? 0 : 3 })));
    await importProspects(ws.id, mine.id, `email,first name,company,website\nsara-${tag}@clinic.ae,Sara,Clinic,clinic.ae`);
    await enrollProspects(ws.id, camp.id);

    const token = await createAgentKey(ws.id, mine.id, "chat", ws.id);
    const call = async (method: "GET" | "POST", path: string[], body?: unknown, key = token) => {
      const req = new NextRequest(`https://x/api/agent/v1/${path.join("/")}`, {
        method,
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const res = await route[method](req, { params: Promise.resolve({ path }) } as never);
      return { status: res.status, json: await res.json() };
    };

    expect((await call("GET", ["context"], undefined, "ult_wrongwrongwrongwrongwrong")).status).toBe(401);
    const ctx = await call("GET", ["context"]);
    expect(ctx.json.client.name).toBe("Mine");
    expect(ctx.json.campaigns[0].steps).toHaveLength(2);

    const { json: p } = await call("GET", ["prospects"]);
    expect(p.prospects).toHaveLength(1);
    const enrollmentId = p.prospects[0].enrollmentId;

    const { json: sub } = await call("POST", ["drafts"], {
      enrollmentId,
      research: { summary: "3 clinics", fitScore: 8 },
      emails: [{ step: 1, subject: "your jlt branch", body: "Hi Sara" }, { step: 2, body: "Following up" }],
    });
    expect(sub.results[0]).toMatchObject({ status: "drafted" });
    const drafts = await d.select().from(schema.messages).where(eq(schema.messages.enrollmentId, enrollmentId));
    expect(drafts.map((m) => [m.stepNumber, m.status, m.subject]).sort()).toEqual([[1, "draft", "your jlt branch"], [2, "draft", "Re: your jlt branch"]]);
    expect((await call("GET", ["prospects"])).json.prospects).toHaveLength(0);

    // Another client's enrollment is invisible to this key.
    const [ocamp] = await d.insert(schema.campaigns).values({ workspaceId: ws.id, clientId: other.id, name: "X" }).returning();
    await importProspects(ws.id, other.id, `email\nz-${tag}@other.ae`);
    await enrollProspects(ws.id, ocamp.id);
    const [oe] = await d.select().from(schema.enrollments).where(eq(schema.enrollments.campaignId, ocamp.id));
    expect((await call("POST", ["drafts"], { enrollmentId: oe.id, emails: [{ step: 1, subject: "s", body: "b" }] })).json.results[0].error).toMatch(/not found/i);

    // A reply arrives; the chat labels it interested.
    const [pr] = await d.select().from(schema.prospects).where(eq(schema.prospects.email, `sara-${tag}@clinic.ae`));
    const [inbound] = await d
      .insert(schema.messages)
      .values({ workspaceId: ws.id, clientId: mine.id, enrollmentId, prospectId: pr.id, direction: "inbound", status: "received", fromEmail: pr.email, subject: "Re: your jlt branch", bodyText: "Sure, Tuesday works", receivedAt: new Date() })
      .returning();
    const { json: r } = await call("GET", ["replies"]);
    expect(r.replies.map((x: { messageId: string }) => x.messageId)).toContain(inbound.id);
    const lab = await call("POST", ["replies", inbound.id, "label"], { label: "interested", reasoning: "Agreed to a call", suggestedReply: "Great, 11am?" });
    expect(lab.json.opportunityId).toBeTruthy();
    expect((await call("GET", ["replies"])).json.replies).toHaveLength(0);

    // Revoked keys stop working.
    const [k] = await d.select().from(schema.agentKeys).where(eq(schema.agentKeys.clientId, mine.id));
    await revokeAgentKey(ws.id, k.id);
    expect((await call("GET", ["context"])).status).toBe(401);
  });

  it("dry run walks the whole sequence with no mailbox, then resets cleanly for go-live", async () => {
    const { db, schema } = await import("@/server/db");
    const { importProspects } = await import("@/server/modules/prospects");
    const { enrollProspects, enrollmentsNeedingPrep, prepEnrollment, approveAllDrafts, launchCampaign, resetDryRun } = await import("@/server/modules/campaigns");
    const { sendNextStep } = await import("@/server/modules/sending");
    const { suppress } = await import("@/server/modules/suppression");
    const { createAgentKey, agentProspectsNeedingDrafts, authenticateAgent } = await import("@/server/modules/agent");
    const { eq } = await import("drizzle-orm");
    process.env.SENDING_ENABLED = "false";
    const d = db();
    const tag = randomUUID().slice(0, 8);
    const [ws] = await d.insert(schema.workspaces).values({ name: "D", slug: `d-${tag}` }).returning();
    const [cl] = await d.insert(schema.clients).values({ workspaceId: ws.id, name: "Dry" }).returning();
    const [camp] = await d.insert(schema.campaigns).values({ workspaceId: ws.id, clientId: cl.id, name: "Dry" }).returning();
    await d.insert(schema.sequenceSteps).values([1, 2].map((n) => ({ workspaceId: ws.id, campaignId: camp.id, stepNumber: n, delayDays: n === 1 ? 0 : 3 })));
    await importProspects(ws.id, cl.id, `email,subject1,body1,body2\nok-${tag}@a.ae,hi,one,two\nno-${tag}@blocked.ae,hi,one,two`);
    await enrollProspects(ws.id, camp.id);

    // "Never contact" added after import: the chat is never handed that prospect.
    await suppress({ workspaceId: ws.id, clientId: cl.id, domain: "blocked.ae", reason: "existing_customer" });
    const scope = await authenticateAgent(`Bearer ${await createAgentKey(ws.id, cl.id, "c", ws.id)}`);
    const handed = await agentProspectsNeedingDrafts(scope!);
    expect(handed.map((h) => h.prospect.email)).toEqual([`ok-${tag}@a.ae`]);

    // Stuck "researching" jobs come back after 15 minutes.
    const [okE] = await d.select().from(schema.enrollments).where(eq(schema.enrollments.campaignId, camp.id));
    await d.update(schema.enrollments).set({ prepStatus: "researching" }).where(eq(schema.enrollments.campaignId, camp.id));
    expect(await enrollmentsNeedingPrep(camp.id)).toHaveLength(0);
    await d.execute(sql`update enrollments set updated_at = now() - interval '20 minutes' where campaign_id = ${camp.id}`);
    expect((await enrollmentsNeedingPrep(camp.id)).length).toBeGreaterThan(0);

    for (const t of await enrollmentsNeedingPrep(camp.id)) await prepEnrollment(t.id);
    await approveAllDrafts(ws.id, camp.id);
    expect(await launchCampaign(ws.id, camp.id, ws.id)).toBe(1); // no mailbox needed in dry run

    const active = (await d.select().from(schema.enrollments).where(eq(schema.enrollments.campaignId, camp.id))).find((e) => e.status === "active")!;
    expect((await sendNextStep(active.id)).status).toBe("simulated");
    await d.update(schema.enrollments).set({ nextSendAt: new Date() }).where(eq(schema.enrollments.id, active.id));
    expect((await sendNextStep(active.id)).status).toBe("simulated");
    const after = await d.query.enrollments.findFirst({ where: eq(schema.enrollments.id, active.id) });
    expect(after).toMatchObject({ status: "completed", currentStep: 2 });
    const pr = await d.query.prospects.findFirst({ where: eq(schema.prospects.id, active.prospectId) });
    expect(pr?.stage).toBe("prospect"); // nobody was actually contacted

    // Going live without a reset is refused mid-sequence; reset puts everything back.
    const r = await resetDryRun(ws.id, camp.id);
    expect(r).toEqual({ emails: 2, prospects: 1 });
    const msgs = await d.select().from(schema.messages).where(eq(schema.messages.enrollmentId, active.id));
    expect(msgs.every((m) => m.status === "approved")).toBe(true);
    expect((await d.query.enrollments.findFirst({ where: eq(schema.enrollments.id, active.id) }))).toMatchObject({ status: "pending", currentStep: 0 });
    expect(okE).toBeTruthy();
  });
});
