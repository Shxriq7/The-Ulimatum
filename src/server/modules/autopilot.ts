import "server-only";
import { and, count, countDistinct, desc, eq, gte, inArray, ne, notExists, notInArray } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { config } from "@/lib/env";
import { missingAnswers } from "@/lib/profile";
import { checkDrafts, createCampaign, enrollProspects, launchCampaign } from "./campaigns";
import { getProfile, type ClientScope } from "./profile";
import { logEvent } from "./events";

/**
 * Autopilot: a client's chat finds companies and writes, the app checks and sends, and nobody approves each email.
 * What stands in for the person: the checks in email-checks.ts, the refused list, and the stop signals below.
 */

type Client = typeof schema.clients.$inferSelect;

const owned = (s: ClientScope) => and(eq(schema.clients.id, s.clientId), eq(schema.clients.workspaceId, s.workspaceId));

async function getClient(s: ClientScope): Promise<Client> {
  const c = await db().query.clients.findFirst({ where: owned(s) });
  if (!c) throw new Error("Client not found");
  return c;
}

/** Turn it on once, at the end of setup. Creates and launches the campaign, and takes in any drafts already waiting. */
export async function startAutopilot(s: ClientScope, userId: string, confirmedHalal: boolean) {
  const client = await getClient(s);
  if (client.status === "churned") throw new Error("This client has left. Change their status first.");
  if (!confirmedHalal) throw new Error("Confirm the business is halal first.");
  const missing = Object.keys(missingAnswers((await getProfile(s)).profile));
  if (missing.length) throw new Error(`Finish the client's details first. Missing: ${missing.join(", ")}.`);

  const d = db();
  const campaign =
    (await d.query.campaigns.findFirst({
      where: and(eq(schema.campaigns.clientId, s.clientId), eq(schema.campaigns.workspaceId, s.workspaceId), notInArray(schema.campaigns.status, ["completed", "archived"])),
      orderBy: [desc(schema.campaigns.createdAt)],
    })) ?? (await createCampaign(s.workspaceId, s.clientId, "Outreach"));
  await launchCampaign(s.workspaceId, campaign.id, userId);
  await d.update(schema.clients).set({ autopilotAt: new Date(), status: "active", pausedReason: null }).where(owned(s));
  await logEvent({ ...s, entityType: "client", entityId: s.clientId, type: "autopilot.started", actor: userId, payload: { campaignId: campaign.id, confirmedHalal } });

  const waiting = await d
    .select({ id: schema.enrollments.id })
    .from(schema.enrollments)
    .where(and(eq(schema.enrollments.campaignId, campaign.id), eq(schema.enrollments.status, "pending"), eq(schema.enrollments.prepStatus, "drafted")));
  for (const e of waiting) await checkDrafts(e.id);
  return { campaign: campaign.name };
}

/** Stops every email for this client, follow-ups included. Replies keep coming in. */
export async function pauseClient(workspaceId: string, clientId: string, reason: string | null, actor: string) {
  await db().update(schema.clients).set({ status: "paused", pausedReason: reason }).where(and(owned({ workspaceId, clientId }), ne(schema.clients.status, "churned")));
  await logEvent({ workspaceId, clientId, entityType: "client", entityId: clientId, type: "client.paused", actor, payload: { reason } });
}

export async function resumeClient(workspaceId: string, clientId: string, actor: string) {
  const c = await getClient({ workspaceId, clientId });
  await db()
    .update(schema.clients)
    // Restarting the clock means the signals that caused the pause don't trip it again straight away.
    .set({ status: "active", pausedReason: null, autopilotAt: c.autopilotAt ? new Date() : null })
    .where(owned({ workspaceId, clientId }));
  await logEvent({ workspaceId, clientId, entityType: "client", entityId: clientId, type: "client.resumed", actor });
}

const DAY = 86_400_000;

/** A reason to stop sending for this client, or null. Looks at the last 7 days, or since autopilot last (re)started. */
export async function stopSignal(client: Client, now = new Date()): Promise<string | null> {
  const d = db();
  const since = new Date(Math.max(now.getTime() - 7 * DAY, client.autopilotAt?.getTime() ?? 0));
  const recent = new Date(Math.max(now.getTime() - DAY, since.getTime()));
  const m = schema.messages;
  const mine = and(eq(m.clientId, client.id), eq(m.workspaceId, client.workspaceId));
  const labelled = (label: "bounce" | "unsubscribe") =>
    d
      .select({ n: countDistinct(m.prospectId) })
      .from(schema.replyClassifications)
      .innerJoin(m, eq(m.id, schema.replyClassifications.messageId))
      .where(and(mine, eq(schema.replyClassifications.label, label), gte(schema.replyClassifications.createdAt, since)));
  const [[sent], [bounced], [left], [unclear]] = await Promise.all([
    d.select({ n: count() }).from(m).where(and(mine, eq(m.direction, "outbound"), gte(m.sentAt, since))),
    labelled("bounce"),
    labelled("unsubscribe"),
    d.select({ n: count() }).from(m).where(and(mine, eq(m.status, "uncertain"), gte(m.updatedAt, recent))),
  ]);
  if (unclear.n >= 3) return `Gmail failed on ${unclear.n} sends in a day. Reconnect or check the mailbox.`;
  if (bounced.n >= 3 && bounced.n / Math.max(1, sent.n) >= 0.05) return `${bounced.n} of the last ${sent.n} emails bounced. The addresses being found are bad.`;
  if (left.n >= 5 && left.n / Math.max(1, sent.n) >= 0.05) return `${left.n} of the last ${sent.n} people asked us to stop. The targeting or the message is off.`;
  return null;
}

const activeCampaign = (s: ClientScope) =>
  db().query.campaigns.findFirst({
    where: and(eq(schema.campaigns.clientId, s.clientId), eq(schema.campaigns.workspaceId, s.workspaceId), eq(schema.campaigns.status, "active")),
    orderBy: [desc(schema.campaigns.createdAt)],
  });

/** On autopilot, imported prospects join the running campaign by themselves. Only people no campaign has touched. */
export async function enrollNewProspects(s: ClientScope): Promise<number> {
  const client = await getClient(s);
  if (!client.autopilotAt || client.status !== "active") return 0;
  const campaign = await activeCampaign(s);
  if (!campaign) return 0;
  const d = db();
  const p = schema.prospects;
  const fresh = await d
    .select({ id: p.id })
    .from(p)
    .where(
      and(
        eq(p.clientId, s.clientId),
        eq(p.workspaceId, s.workspaceId),
        eq(p.stage, "prospect"),
        notExists(d.select({ id: schema.enrollments.id }).from(schema.enrollments).where(eq(schema.enrollments.prospectId, p.id))),
      ),
    )
    .limit(500);
  return fresh.length ? enrollProspects(s.workspaceId, campaign.id, fresh.map((x) => x.id)) : 0;
}

/** What the client's chat needs to know before it does anything, including what to raise with the operator. */
export async function autopilotStatus(s: ClientScope) {
  const client = await getClient(s);
  const d = db();
  const [campaign, mailboxes] = await Promise.all([
    activeCampaign(s),
    d.select().from(schema.mailboxes).where(and(eq(schema.mailboxes.clientId, s.clientId), eq(schema.mailboxes.workspaceId, s.workspaceId))),
  ]);
  const live = config.sendingEnabled();
  const on = Boolean(client.autopilotAt);
  const running = on && client.status === "active" && Boolean(campaign);
  const ready = mailboxes.filter((m) => ["active", "warming"].includes(m.status));

  const attention: string[] = [];
  if (client.status === "paused") attention.push(`Paused. ${client.pausedReason ?? "The operator paused this client."}`);
  if (on && client.status !== "paused" && !campaign) attention.push("No campaign is running.");
  if (live && !ready.length) attention.push("No working mailbox is connected, so nothing can be sent.");
  for (const m of mailboxes) if (m.lastError) attention.push(`Mailbox ${m.email} has a problem: ${m.lastError.slice(0, 200)}`);

  let newProspectsNeeded = 0;
  if (running && campaign) {
    const [{ n: waiting }] = await d
      .select({ n: count() })
      .from(schema.enrollments)
      .where(and(eq(schema.enrollments.campaignId, campaign.id), eq(schema.enrollments.currentStep, 0), inArray(schema.enrollments.status, ["pending", "active"])));
    // Two days of sending in hand is enough. More would be research nobody uses yet.
    const perDay = ready.reduce((n, m) => n + m.dailySendLimit, 0) || 10;
    newProspectsNeeded = Math.min(25, Math.max(0, perDay * 2 - waiting));
  }
  return { on, running, sending: live ? ("live" as const) : ("dry run: nothing is emailed" as const), newProspectsNeeded, attention };
}
