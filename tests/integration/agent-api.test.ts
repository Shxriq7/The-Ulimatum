/** Chat connection API: key scoping, drafts in, replies labelled, against real Postgres. */
import { describe, expect, it, beforeAll } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";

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
});
