import "server-only";
import { createECDH } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { sendNotification } from "web-push";
import { z } from "zod";
import { deriveKey } from "@/lib/crypto";
import { config } from "@/lib/env";
import { db, schema } from "@/server/db";
import { logEvent } from "./events";

/** What the service worker (public/sw.js) receives. */
export type PushPayload = { title: string; body: string; url: string; tag: string };
type Scope = { workspaceId: string; clientId: string; userId: string };

// The browser hands us the address to post to, so only accept the real push services. Anything else could point our server at itself.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
const isPushEndpoint = (raw: string) => {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.port && !u.username && PUSH_HOSTS.test(u.hostname);
  } catch {
    return false;
  }
};

const Device = z.object({
  endpoint: z.string().max(2000).refine(isPushEndpoint, "Unknown push service"),
  p256dh: z.string().regex(/^[\w-]{80,100}$/),
  auth: z.string().regex(/^[\w-]{16,40}$/),
});
export type DeviceInput = z.infer<typeof Device>;

let cached: { publicKey: string; privateKey: string } | undefined;
function vapidKeys() {
  if (!cached) {
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(deriveKey("web-push-vapid-v1"));
    cached = { publicKey: ecdh.getPublicKey("base64url"), privateKey: deriveKey("web-push-vapid-v1").toString("base64url") };
  }
  return cached;
}

/** Null when ENCRYPTION_KEY isn't set: the portal then doesn't offer notifications. */
export function vapidPublicKey(): string | null {
  try {
    return vapidKeys().publicKey;
  } catch {
    return null;
  }
}

/** A shared browser belongs to whoever turned notifications on last. */
export async function addDevice(scope: Scope, input: DeviceInput): Promise<string> {
  const device = Device.parse(input);
  const [row] = await db()
    .insert(schema.pushSubscriptions)
    .values({ ...scope, ...device })
    .onConflictDoUpdate({ target: schema.pushSubscriptions.endpoint, set: { ...scope, p256dh: device.p256dh, auth: device.auth, updatedAt: new Date() } })
    .returning({ id: schema.pushSubscriptions.id });
  return row.id;
}

export async function removeDevice(scope: Scope, endpoint: string) {
  const t = schema.pushSubscriptions;
  await db().delete(t).where(and(eq(t.endpoint, endpoint), eq(t.userId, scope.userId), eq(t.clientId, scope.clientId), eq(t.workspaceId, scope.workspaceId)));
}

type DeviceRow = Pick<typeof schema.pushSubscriptions.$inferSelect, "id" | "endpoint" | "p256dh" | "auth">;

/** Sends to one device. Forgets it if the push service says it's gone. Never throws. */
async function push(workspaceId: string, device: DeviceRow, payload: PushPayload): Promise<boolean> {
  try {
    await sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(payload), {
      vapidDetails: { subject: config.appUrl(), ...vapidKeys() },
      TTL: 3 * 24 * 60 * 60, // a phone that's off for the weekend still gets it
      urgency: "high",
      timeout: 5000,
    });
    return true;
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode;
    const t = schema.pushSubscriptions;
    if (status === 404 || status === 410) await db().delete(t).where(and(eq(t.id, device.id), eq(t.workspaceId, workspaceId)));
    else console.error(`[push] failed (${status ?? "network"})`, err instanceof Error ? err.message : err);
    return false;
  }
}

export async function sendWelcome(scope: Scope, deviceId: string): Promise<boolean> {
  const t = schema.pushSubscriptions;
  const [device] = await db().select().from(t).where(and(eq(t.id, deviceId), eq(t.userId, scope.userId), eq(t.workspaceId, scope.workspaceId)));
  if (!device) return false;
  return push(scope.workspaceId, device, { title: "Notifications are on", body: "We'll tell you here when someone wants to talk.", url: "/portal", tag: "welcome" });
}

/**
 * Tell the client's people that someone answered. Once per opportunity, even if the reply is labelled again or the job reruns.
 * Never throws: a failed notification must not undo or repeat the labelling.
 */
export async function notifyNewOpportunity(o: { workspaceId: string; clientId: string; prospectId: string; question: boolean }) {
  try {
    const d = db();
    const { pushSubscriptions: ps, clientUsers: cu, opportunities: op, prospects: pr, companies: co } = schema;
    // Joined to client_users so someone who lost portal access stops hearing about it.
    const devices = await d
      .select({ id: ps.id, endpoint: ps.endpoint, p256dh: ps.p256dh, auth: ps.auth })
      .from(ps)
      .innerJoin(cu, and(eq(cu.userId, ps.userId), eq(cu.clientId, ps.clientId)))
      .where(and(eq(ps.clientId, o.clientId), eq(ps.workspaceId, o.workspaceId)))
      .orderBy(desc(ps.updatedAt))
      .limit(20);
    if (!devices.length) return;

    const [claimed] = await d
      .update(op)
      .set({ clientNotifiedAt: new Date() })
      .where(and(eq(op.prospectId, o.prospectId), eq(op.clientId, o.clientId), eq(op.workspaceId, o.workspaceId), eq(op.visibleToClient, true), isNull(op.clientNotifiedAt)))
      .returning({ id: op.id });
    if (!claimed) return;

    const [p] = await d
      .select({ first: pr.firstName, last: pr.lastName, title: pr.title, email: pr.email, company: co.name })
      .from(pr)
      .leftJoin(co, eq(co.id, pr.companyId))
      .where(and(eq(pr.id, o.prospectId), eq(pr.workspaceId, o.workspaceId)));
    const name = [p.first, p.last].filter(Boolean).join(" ") || p.company || p.email;
    const role = [p.title, p.company].filter((x) => x && x !== name).join(", ");
    const payload: PushPayload = {
      title: o.question ? `${name} has a question` : `${name} wants to talk`,
      body: role ? `${role}. Tap to read the reply.` : "Tap to read the reply.",
      url: `/portal?o=${claimed.id}#o-${claimed.id}`,
      tag: claimed.id,
    };
    const results = await Promise.all(devices.map((x) => push(o.workspaceId, x, payload)));
    await logEvent({ workspaceId: o.workspaceId, clientId: o.clientId, entityType: "opportunity", entityId: claimed.id, type: "client.notified", payload: { devices: results.length, delivered: results.filter(Boolean).length } });
  } catch (err) {
    console.error("[push] notifyNewOpportunity failed", err);
  }
}
