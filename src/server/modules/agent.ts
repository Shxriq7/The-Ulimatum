import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/server/db";
import { importProspects } from "./prospects";
import { prepEnrollment, needsPrep, stopEnrollment, MIN_FIT } from "./campaigns";
import { autopilotStatus, enrollNewProspects, pauseClient } from "./autopilot";
import { isSuppressed } from "./suppression";
import { applyClassification } from "./replies";
import { logEvent } from "./events";
import { listDoNotContact } from "./profile";

/**
 * The "chat connection": a Claude chat (one per client) does research, drafting and reply sorting
 * outside the app, then writes results back here. Everything is scoped to ONE client by its key.
 * On autopilot its emails go out once they pass the automatic checks. Otherwise a person approves them in the console.
 * It can pause its client, never start or resume one.
 */

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createAgentKey(workspaceId: string, clientId: string, name: string, userId: string) {
  const token = `ult_${randomBytes(24).toString("base64url")}`;
  await db().insert(schema.agentKeys).values({ workspaceId, clientId, name, tokenHash: hash(token), prefix: token.slice(0, 10), createdBy: userId });
  await logEvent({ workspaceId, clientId, entityType: "client", entityId: clientId, type: "agent_key.created", actor: userId, payload: { name } });
  return token;
}

export async function revokeAgentKey(workspaceId: string, keyId: string) {
  await db()
    .update(schema.agentKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.agentKeys.id, keyId), eq(schema.agentKeys.workspaceId, workspaceId)));
}

export type AgentScope = { workspaceId: string; clientId: string; keyId: string };

export async function authenticateAgent(authorization: string | null): Promise<AgentScope | null> {
  const token = authorization?.match(/^Bearer\s+(ult_[A-Za-z0-9_-]{20,})$/)?.[1];
  if (!token) return null;
  const [k] = await db()
    .select()
    .from(schema.agentKeys)
    .where(and(eq(schema.agentKeys.tokenHash, hash(token)), isNull(schema.agentKeys.revokedAt)));
  if (!k) return null;
  await db().update(schema.agentKeys).set({ lastUsedAt: new Date() }).where(eq(schema.agentKeys.id, k.id));
  return { workspaceId: k.workspaceId, clientId: k.clientId, keyId: k.id };
}

/** Who we are selling for, and what each campaign is about. */
export async function agentContext(s: AgentScope) {
  const d = db();
  const client = await d.query.clients.findFirst({ where: and(eq(schema.clients.id, s.clientId), eq(schema.clients.workspaceId, s.workspaceId)) });
  if (!client) throw new Error("Client not found");
  const campaigns = await d.select().from(schema.campaigns).where(eq(schema.campaigns.clientId, s.clientId)).orderBy(desc(schema.campaigns.createdAt));
  const steps = campaigns.length
    ? await d.select().from(schema.sequenceSteps).where(inArray(schema.sequenceSteps.campaignId, campaigns.map((c) => c.id))).orderBy(asc(schema.sequenceSteps.stepNumber))
    : [];
  const autopilot = await autopilotStatus(s);
  return {
    autopilot,
    client: {
      name: client.name,
      website: client.website,
      offer: client.offer,
      icp: client.icp,
      /** False = the client hasn't finished their guided setup, so some answers may be missing. */
      setupComplete: Boolean(client.onboardingCompletedAt),
    },
    doNotContact: await listDoNotContact(s),
    campaigns: campaigns.map((c) => ({
      id: c.id,
      name: c.name,
      status: c.status,
      brief: c.brief,
      steps: steps.filter((st) => st.campaignId === c.id).map((st) => ({ step: st.stepNumber, delayDays: st.delayDays, guidance: [st.subjectTemplate, st.bodyTemplate].filter(Boolean).join("\n") || null })),
    })),
    rules: [
      "Write plain-text emails: 60-120 words for step 1, 30-70 for follow-ups. No links unless the brief gives one.",
      "Open with something specific and true about the prospect. Never invent facts, numbers or claims.",
      "Claims about the client come only from offer.proofPoints and the rest of the offer. Never say anything listed in offer.avoid.",
      "Skip anyone matching icp.exclusions, and every email or domain in doNotContact.",
      "Never write to a haram business: riba-based banks, lenders and insurers, alcohol, gambling, pork, tobacco, adult content, fortune telling and the like. If the client itself turns out to be one, POST /pause and say why.",
      "Email 1 ends with an easy way out, such as: If it's not for you, reply no and I won't write again.",
      "One low-friction call to action. No signature (the app appends it).",
      "Follow-ups can leave the subject empty: they reply in the same thread.",
      autopilot.on
        ? "Nobody reads your emails before they go out. They're sent as soon as they pass the automatic checks, so write each one as the final version."
        : "Nothing you send here is emailed until a person approves it in the console.",
    ],
  };
}

/** Enrolled prospects that still need research + emails. */
export async function agentProspectsNeedingDrafts(s: AgentScope, limit = 25) {
  await enrollNewProspects(s);
  const rows = await db()
    .select({ e: schema.enrollments, p: schema.prospects, company: schema.companies, campaign: schema.campaigns.name })
    .from(schema.enrollments)
    .innerJoin(schema.prospects, eq(schema.prospects.id, schema.enrollments.prospectId))
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.enrollments.campaignId))
    .leftJoin(schema.companies, eq(schema.companies.id, schema.prospects.companyId))
    .where(and(eq(schema.enrollments.clientId, s.clientId), eq(schema.enrollments.workspaceId, s.workspaceId), inArray(schema.enrollments.status, ["pending", "active"]), needsPrep()))
    .orderBy(asc(schema.enrollments.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
  // Never hand the chat someone on the do-not-contact list; stop their enrollment instead.
  const allowed = [];
  for (const r of rows) {
    if (await isSuppressed(s.workspaceId, s.clientId, r.p.email)) {
      await stopEnrollment(r.e, "suppressed");
      continue;
    }
    allowed.push(r);
  }
  return allowed.map(({ e, p, company, campaign }) => ({
    enrollmentId: e.id,
    campaignId: e.campaignId,
    campaign,
    prospect: { email: p.email, firstName: p.firstName, lastName: p.lastName, title: p.title, linkedinUrl: p.linkedinUrl, notes: p.research?.summary ?? null },
    company: company ? { name: company.name, domain: company.domain, industry: company.industry, city: company.city, country: company.country } : null,
    lastError: e.prepError,
  }));
}

export const DraftSubmission = z.object({
  enrollmentId: z.uuid(),
  research: z
    .object({
      summary: z.string().max(2000).optional(),
      personalizationHooks: z.array(z.string().max(500)).max(10).optional(),
      sources: z.array(z.object({ url: z.string().max(500), note: z.string().max(300).optional() })).max(10).optional(),
      fitScore: z.number().min(0).max(10).optional(),
      fitReason: z.string().max(500).optional(),
      halal: z.boolean().optional(),
      halalReason: z.string().max(300).optional(),
    })
    .optional(),
  emails: z.array(z.object({ step: z.number().int().min(1).max(9), subject: z.string().max(200).default(""), body: z.string().min(1).max(5000) })).max(9).default([]),
});

/**
 * Save research + emails for one enrollment. On autopilot they're approved if they pass the checks and refused with the
 * reasons if they don't; otherwise they wait as drafts. A haram or poor-fit prospect is dropped, no emails needed.
 */
export async function agentSubmitDraft(s: AgentScope, input: z.infer<typeof DraftSubmission>) {
  const d = db();
  const e = await d.query.enrollments.findFirst({
    where: and(eq(schema.enrollments.id, input.enrollmentId), eq(schema.enrollments.clientId, s.clientId), eq(schema.enrollments.workspaceId, s.workspaceId)),
  });
  if (!e) throw new Error("Enrollment not found for this client");
  const prospect = await d.query.prospects.findFirst({ where: eq(schema.prospects.id, e.prospectId) });
  if (!prospect || (await isSuppressed(s.workspaceId, s.clientId, prospect.email))) throw new Error("This prospect is on the do-not-contact list");
  if (!["pending", "active"].includes(e.status)) throw new Error(`Enrollment is ${e.status}; drafts not accepted`);
  const { halal, halalReason, fitScore, fitReason } = input.research ?? {};
  if (halal === false) {
    await stopEnrollment(e, "refused", halalReason);
    return { enrollmentId: e.id, status: "refused" };
  }
  if (fitScore !== undefined && fitScore < MIN_FIT && (await autopilotStatus(s)).on) {
    await stopEnrollment(e, "poor_fit", fitReason);
    return { enrollmentId: e.id, status: "dropped" };
  }
  if (!input.emails.length) throw new Error("Write one email per campaign step");
  await d
    .update(schema.prospects)
    .set({
      research: sql`coalesce(${schema.prospects.research}, '{}'::jsonb) || ${JSON.stringify({
        ...(input.research ?? {}),
        preparedEmails: input.emails,
        researchedAt: new Date().toISOString(),
        model: "claude-chat",
      })}::jsonb`,
    })
    .where(eq(schema.prospects.id, e.prospectId));
  await prepEnrollment(e.id);
  const after = await d.query.enrollments.findFirst({ where: eq(schema.enrollments.id, e.id) });
  if (after?.status === "stopped") return { enrollmentId: e.id, status: after.stoppedReason?.startsWith("refused") ? "refused" : "dropped" };
  if (after?.prepStatus !== "drafted") throw new Error(after?.prepError ?? "Could not create drafts");
  const waiting = await d.query.messages.findFirst({ where: and(eq(schema.messages.enrollmentId, e.id), eq(schema.messages.status, "draft")) });
  return { enrollmentId: e.id, status: waiting ? "drafted" : "approved", ...(after.prepError ? { warning: after.prepError } : {}) };
}

/** Replies nobody (no rule, no AI, no human) has placed yet. */
export async function agentRepliesNeedingLabels(s: AgentScope, limit = 25) {
  const d = db();
  const inbound = await d
    .select({ m: schema.messages, p: schema.prospects })
    .from(schema.messages)
    .innerJoin(schema.prospects, eq(schema.prospects.id, schema.messages.prospectId))
    .where(and(eq(schema.messages.clientId, s.clientId), eq(schema.messages.workspaceId, s.workspaceId), eq(schema.messages.direction, "inbound")))
    .orderBy(desc(schema.messages.receivedAt))
    .limit(200);
  if (!inbound.length) return [];
  const labels = await d
    .select()
    .from(schema.replyClassifications)
    .where(inArray(schema.replyClassifications.messageId, inbound.map((x) => x.m.id)))
    .orderBy(desc(schema.replyClassifications.createdAt));
  const latest = (id: string) => labels.find((l) => l.messageId === id);
  const open = inbound.filter((x) => {
    const l = latest(x.m.id);
    return !l || (l.label === "other" && l.classifiedBy === "rules");
  });
  const out = [];
  for (const { m, p } of open.slice(0, Math.min(Math.max(limit, 1), 50))) {
    const original = m.gmailThreadId
      ? await d.query.messages.findFirst({
          where: and(eq(schema.messages.gmailThreadId, m.gmailThreadId), eq(schema.messages.direction, "outbound")),
          orderBy: [desc(schema.messages.sentAt)],
        })
      : undefined;
    out.push({
      messageId: m.id,
      receivedAt: m.receivedAt,
      from: m.fromEmail,
      prospect: { firstName: p.firstName, lastName: p.lastName, title: p.title, stage: p.stage },
      subject: m.subject,
      reply: (m.bodyText ?? "").slice(0, 8000),
      ourLastEmail: original ? { subject: original.subject, body: (original.bodyText ?? "").slice(0, 4000) } : null,
    });
  }
  return out;
}

export const LabelSubmission = z.object({
  label: z.enum(["interested", "question", "not_now", "not_interested", "unsubscribe", "out_of_office", "bounce", "wrong_person", "other"]),
  reasoning: z.string().max(1000).default(""),
  suggestedReply: z.string().max(3000).nullable().default(null),
});

/** Label a reply. Same effects as the inbox: unsubscribes suppress, interested opens an opportunity. Never sends. */
export async function agentLabelReply(s: AgentScope, messageId: string, input: z.infer<typeof LabelSubmission>) {
  const m = await db().query.messages.findFirst({
    where: and(eq(schema.messages.id, messageId), eq(schema.messages.clientId, s.clientId), eq(schema.messages.workspaceId, s.workspaceId), eq(schema.messages.direction, "inbound")),
  });
  if (!m) throw new Error("Reply not found for this client");
  const opportunityId = await applyClassification(messageId, { ...input, confidence: 0.8, referral: null, returnDate: null, model: "claude-chat" });
  return { messageId, label: input.label, opportunityId };
}

export async function agentImportProspects(s: AgentScope, csv: string) {
  if (csv.length > 5_000_000) throw new Error("CSV too large (max 5 MB)");
  return importProspects(s.workspaceId, s.clientId, csv, "chat");
}

export const PauseSubmission = z.object({ reason: z.string().trim().min(5).max(500) });

/** The chat's emergency stop. Only the operator can resume. */
export async function agentPause(s: AgentScope, reason: string) {
  await pauseClient(s.workspaceId, s.clientId, reason, `agent:${s.keyId}`);
  return { paused: true };
}
