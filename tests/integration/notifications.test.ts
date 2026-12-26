/** Phone notifications: who gets one, and only once. Real Postgres, fake push service. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createECDH, randomBytes, randomUUID } from "node:crypto";

const send = vi.hoisted(() => vi.fn());
vi.mock("web-push", () => ({ sendNotification: send }));

const url = process.env.TEST_DATABASE_URL;

function device() {
  const ecdh = createECDH("prime256v1");
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, p256dh: ecdh.generateKeys("base64url"), auth: randomBytes(16).toString("base64url") };
}

describe.skipIf(!url)("notifications (db)", () => {
  beforeAll(() => {
    Object.assign(process.env, { DATABASE_URL: url, ENCRYPTION_KEY: randomBytes(32).toString("base64"), APP_URL: "https://example.com" });
  });
  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({ statusCode: 201, body: "", headers: {} });
  });

  async function setup() {
    const { db, schema } = await import("@/server/db");
    const d = db();
    const tag = randomUUID().slice(0, 8);
    const [ws] = await d.insert(schema.workspaces).values({ name: "N", slug: `n-${tag}` }).returning();
    const make = async (name: string) => {
      const [client] = await d.insert(schema.clients).values({ workspaceId: ws.id, name }).returning();
      const [{ id: userId }] = await d.execute<{ id: string }>(sql`insert into auth.users (email) values (${`${name}-${tag}@x.com`}) returning id`);
      await d.insert(schema.profiles).values({ id: userId, email: `${name}-${tag}@x.com` }).onConflictDoNothing();
      await d.insert(schema.clientUsers).values({ workspaceId: ws.id, clientId: client.id, userId });
      return { workspaceId: ws.id, clientId: client.id, userId };
    };
    const reply = async (clientId: string, firstName: string | null) => {
      const [p] = await d.insert(schema.prospects).values({ workspaceId: ws.id, clientId, email: `${randomUUID()}@p.com`, firstName, title: "Owner" }).returning();
      const [m] = await d.insert(schema.messages).values({ workspaceId: ws.id, clientId, prospectId: p.id, direction: "inbound", status: "received", fromEmail: p.email, bodyText: "Yes" }).returning();
      return m.id;
    };
    return { d, schema, make, reply };
  }
  const label = (l: "interested" | "question" | "not_interested") => ({ label: l, confidence: 1, reasoning: "", referral: null, returnDate: null, suggestedReply: null, model: "test" });

  it("tells only that client's current users, once per opportunity", async () => {
    const { d, schema, make, reply } = await setup();
    const { addDevice, removeDevice } = await import("@/server/modules/notifications");
    const { applyClassification } = await import("@/server/modules/replies");
    const { eq } = await import("drizzle-orm");
    const a = await make("a");
    const b = await make("b");
    const [phone, laptop, other] = [device(), device(), device()];
    await addDevice(a, phone);
    await addDevice(a, laptop);
    await addDevice(b, other);

    await applyClassification(await reply(a.clientId, "Omar"), label("not_interested"));
    expect(send).not.toHaveBeenCalled();

    const id = await reply(a.clientId, "Sara");
    const opp = await applyClassification(id, label("question"));
    expect(send.mock.calls.map((c) => c[0].endpoint).sort()).toEqual([phone.endpoint, laptop.endpoint].sort());
    expect(JSON.parse(String(send.mock.calls[0][1]))).toMatchObject({ title: "Sara has a question", body: "Owner. Tap to read the reply.", url: `/portal?o=${opp}#o-${opp}` });
    await applyClassification(id, label("interested")); // labelled again
    expect(send).toHaveBeenCalledTimes(2);

    // Someone else can't remove your device
    await removeDevice(b, phone.endpoint);
    await removeDevice(a, laptop.endpoint);
    await applyClassification(await reply(a.clientId, "Ali"), label("interested"));
    expect(send).toHaveBeenCalledTimes(3);

    // Access removed: silence
    await d.delete(schema.clientUsers).where(eq(schema.clientUsers.userId, a.userId));
    await applyClassification(await reply(a.clientId, "Huda"), label("interested"));
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("forgets dead devices, and a push failure never breaks labelling", async () => {
    const { d, schema, make, reply } = await setup();
    const { addDevice } = await import("@/server/modules/notifications");
    const { applyClassification } = await import("@/server/modules/replies");
    const { eq } = await import("drizzle-orm");
    const a = await make("a");
    await addDevice(a, device());
    const count = async () => (await d.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.clientId, a.clientId))).length;

    vi.spyOn(console, "error").mockImplementation(() => {});
    send.mockRejectedValueOnce(Object.assign(new Error("down"), { statusCode: 503 }));
    expect(await applyClassification(await reply(a.clientId, "Sara"), label("interested"))).toBeTruthy();
    expect(await count()).toBe(1);
    send.mockRejectedValueOnce(Object.assign(new Error("gone"), { statusCode: 410 }));
    expect(await applyClassification(await reply(a.clientId, "Ali"), label("interested"))).toBeTruthy();
    expect(await count()).toBe(0);
  });

  it("moves a shared browser to its new user and refuses addresses that aren't push services", async () => {
    const { d, schema, make } = await setup();
    const { addDevice } = await import("@/server/modules/notifications");
    const { eq } = await import("drizzle-orm");
    const a = await make("a");
    const b = await make("b");
    const shared = device();
    await addDevice(a, shared);
    await addDevice(b, shared);
    const rows = await d.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.endpoint, shared.endpoint));
    expect(rows.map((r) => r.clientId)).toEqual([b.clientId]);
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://169.254.169.254/latest", "https://localhost/x", "https://fcm.googleapis.com.evil.com/x", "https://evilpush.apple.com/x", "https://u@web.push.apple.com/x"])
      await expect(addDevice(a, { ...shared, endpoint })).rejects.toThrow();
    await addDevice(a, { ...device(), endpoint: "https://web.push.apple.com/abc" });
  });
});
