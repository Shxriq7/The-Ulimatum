/** Autopilot end to end against real Postgres, Gmail mocked. Skipped unless TEST_DATABASE_URL is set. */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

const url = process.env.TEST_DATABASE_URL;
const sendEmail = vi.fn(async () => ({ gmailMessageId: `g-${randomUUID()}`, gmailThreadId: `t-${randomUUID()}`, rfcMessageId: "<m@x>" }));
vi.mock("@/server/integrations/gmail/client", () => ({ gmailFor: () => ({}), sendEmail, emailAddress: (s: string) => s }));
vi.mock("@/server/modules/schedule", async (orig) => ({ ...(await orig<object>()), isInSendWindow: () => true }));

const first = (name: string) => `Hi ${name}, your site says every booking still comes in by phone, and that the front desk closes at noon on Fridays. We make booking software for clinics that answers those calls for you. Would a short call next week be useful? If it's not for you, reply no and I won't write again.`;
const emails = (name: string) => [
  { step: 1, subject: "your phone bookings", body: first(name) },
  { step: 2, subject: "", body: `Hi ${name}, did you get a chance to look at this one yet?` },
  { step: 3, subject: "", body: "Last note from me on this. Is somebody else the right person to ask?" },
];
const research = { summary: "Phone-only bookings", sources: [{ url: "https://clinic.ae/contact" }], fitScore: 8, halal: true };

describe.skipIf(!url)("autopilot (db)", () => {
  beforeAll(() => {
    Object.assign(process.env, { DATABASE_URL: url, ENCRYPTION_KEY: randomBytes(32).toString("base64"), SENDING_ENABLED: "true" });
    delete process.env.ANTHROPIC_API_KEY;
  });

  it("runs from import to send with no approval, and stops itself", async () => {
    const { db, schema } = await import("@/server/db");
    const auto = await import("@/server/modules/autopilot");
    const agent = await import("@/server/modules/agent");
    const { sendNextStep } = await import("@/server/modules/sending");
    const { applyClassification } = await import("@/server/modules/replies");
    const d = db();
    const tag = randomUUID().slice(0, 8);
    const user = randomUUID();
    const [ws] = await d.insert(schema.workspaces).values({ name: "P", slug: `p-${tag}` }).returning();
    const [cl] = await d.insert(schema.clients).values({ workspaceId: ws.id, name: "Clinic soft" }).returning();
    const s = { workspaceId: ws.id, clientId: cl.id, keyId: randomUUID() };
    const client = async () => (await d.select().from(schema.clients).where(eq(schema.clients.id, cl.id)))[0];

    await expect(auto.startAutopilot(s, user, false)).rejects.toThrow(/halal/);
    await expect(auto.startAutopilot(s, user, true)).rejects.toThrow(/Missing/);
    await d.update(schema.clients).set({ offer: { summary: "Booking software", tone: "Direct" }, icp: { markets: ["UAE"], industries: ["Clinics"], roles: ["Owner"] } }).where(eq(schema.clients.id, cl.id));
    await expect(auto.startAutopilot(s, user, true)).rejects.toThrow(/mailbox/);
    const [mb] = await d.insert(schema.mailboxes).values({ workspaceId: ws.id, clientId: cl.id, email: `m-${tag}@c.com`, status: "warming", dailySendLimit: 5, encryptedRefreshToken: "x" }).returning();
    await auto.startAutopilot(s, user, true);
    expect((await agent.agentContext(s)).autopilot).toMatchObject({ on: true, running: true, newProspectsNeeded: 10, attention: [] });

    const imported = await agent.agentImportProspects(s, `email,first name,company,website,industry\nsara-${tag}@clinic.ae,Sara,Clinic,clinic-${tag}.ae,Healthcare\nomar-${tag}@b.ae,Omar,Bee,b-${tag}.ae,\nx-${tag}@bar.ae,Ali,Palm Casino,x-${tag}.ae,\nzed-${tag}@z.ae,Zed,Zed Co,z-${tag}.ae,\nlow-${tag}@l.ae,Lee,Low,l-${tag}.ae,`);
    expect(imported).toMatchObject({ imported: 4, refused: 1 });
    const list = await agent.agentProspectsNeedingDrafts(s);
    expect(list).toHaveLength(4);
    const id = (p: string) => list.find((x) => x.prospect.email.startsWith(p))!.enrollmentId;

    // Fails the checks: held with reasons, offered again, nothing approved.
    await expect(agent.agentSubmitDraft(s, { enrollmentId: id("sara"), research, emails: emails("Ahmed") })).rejects.toThrow(/greets "ahmed"/);
    await expect(agent.agentSubmitDraft(s, { enrollmentId: id("omar"), emails: emails("Omar") })).rejects.toThrow(/research.halal/);
    expect((await sendNextStep(id("sara"))).status).toBe("skipped");
    expect((await agent.agentProspectsNeedingDrafts(s)).find((x) => x.enrollmentId === id("sara"))?.lastError).toMatch(/Held/);

    // Haram and poor fit are dropped without emails.
    expect(await agent.agentSubmitDraft(s, { enrollmentId: id("zed"), research: { halal: false, halalReason: "Sells beer" }, emails: [] })).toMatchObject({ status: "refused" });
    expect(await agent.agentSubmitDraft(s, { enrollmentId: id("low"), research: { ...research, fitScore: 2 }, emails: [] })).toMatchObject({ status: "dropped" });

    // Fixed: approved, started and sent with nobody clicking anything.
    for (const [p, n] of [["sara", "Sara"], ["omar", "Omar"]]) expect(await agent.agentSubmitDraft(s, { enrollmentId: id(p), research, emails: emails(n) })).toMatchObject({ status: "approved" });
    expect((await sendNextStep(id("sara"))).status).toBe("sent");
    // Follow-ups wait while we can't see replies.
    expect(await sendNextStep(id("sara"))).toMatchObject({ status: "deferred", reason: expect.stringMatching(/replies/) });
    await d.update(schema.mailboxes).set({ lastSyncedAt: new Date() }).where(eq(schema.mailboxes.id, mb.id));
    expect((await sendNextStep(id("sara"))).status).toBe("sent");

    // The chat can stop everything; only the operator resumes.
    await agent.agentPause(s, "Client asked us to hold");
    expect(await sendNextStep(id("omar"))).toMatchObject({ status: "skipped", reason: "client paused" });
    expect((await agent.agentContext(s)).autopilot).toMatchObject({ running: false, newProspectsNeeded: 0, attention: ["Paused. Client asked us to hold"] });
    await auto.resumeClient(ws.id, cl.id, user);

    // Three bounces trip the brake, and the dead address is blocked, not mailer-daemon.
    for (const n of [1, 2, 3]) {
      const [p] = await d.insert(schema.prospects).values({ workspaceId: ws.id, clientId: cl.id, email: `dead${n}-${tag}@d.ae` }).returning();
      const [m] = await d.insert(schema.messages).values({ workspaceId: ws.id, clientId: cl.id, prospectId: p.id, direction: "inbound", status: "received", fromEmail: "mailer-daemon@googlemail.com", receivedAt: new Date() }).returning();
      await applyClassification(m.id, { label: "bounce", confidence: 1, reasoning: "", referral: null, returnDate: null, suggestedReply: null, model: "rules" });
    }
    const blocked = (await d.select().from(schema.suppressions).where(eq(schema.suppressions.workspaceId, ws.id))).map((x) => x.email);
    expect(blocked.sort()).toEqual([1, 2, 3].map((n) => `dead${n}-${tag}@d.ae`));
    const calls = sendEmail.mock.calls.length;
    expect((await sendNextStep(id("omar"))).status).toBe("skipped");
    expect(sendEmail).toHaveBeenCalledTimes(calls);
    expect(await client()).toMatchObject({ status: "paused", pausedReason: expect.stringMatching(/bounced/) });

    // Resuming clears the brake.
    await auto.resumeClient(ws.id, cl.id, user);
    expect((await sendNextStep(id("omar"))).status).toBe("sent");
  });
});
