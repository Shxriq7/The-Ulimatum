import "server-only";
import { and, asc, eq, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { researchAndDraft } from "@/server/integrations/ai/draft";
import { config } from "@/lib/env";
import { fetchSiteText } from "@/server/integrations/web/site-text";
import { assertUnderCap, recordUsage, SpendCapReached } from "./ai-usage";

import { logEvent } from "./events";
import { checkEmails } from "./email-checks";
import { refusedReason } from "./refused";

class PrepBlocked extends Error {}

const d = () => db();

export async function getCampaign(workspaceId: string, campaignId: string) {
  const c = await d().query.campaigns.findFirst({
    where: and(eq(schema.campaigns.id, campaignId), eq(schema.campaigns.workspaceId, workspaceId)),
  });
  if (!c) throw new Error("Campaign not found");
  return c;
}

/** New campaign with the default sequence: opener + 2 follow-ups. */
export async function createCampaign(workspaceId: string, clientId: string, name: string, brief: string | null = null) {
  return d().transaction(async (tx) => {
    const [c] = await tx.insert(schema.campaigns).values({ workspaceId, clientId, name, brief }).returning();
    await tx.insert(schema.sequenceSteps).values([
      { workspaceId, campaignId: c.id, stepNumber: 1, delayDays: 0 },
      { workspaceId, campaignId: c.id, stepNumber: 2, delayDays: 3 },
      { workspaceId, campaignId: c.id, stepNumber: 3, delayDays: 5 },
    ]);
    return c;
  });
}

/** Take a prospect out of a campaign for good. "refused" = a business we don't serve: never offered for outreach again. */
export async function stopEnrollment(e: { id: string; prospectId: string }, reason: "refused" | "poor_fit" | "suppressed", detail?: string) {
  await d()
    .update(schema.enrollments)
    .set({ status: "stopped", stoppedReason: detail ? `${reason}: ${detail}`.slice(0, 500) : reason, prepStatus: "skipped", prepError: null, nextSendAt: null })
    .where(eq(schema.enrollments.id, e.id));
  if (reason === "refused") await d().update(schema.prospects).set({ stage: "do_not_contact" }).where(eq(schema.prospects.id, e.prospectId));
}

/** Enroll prospects (default: every eligible prospect of the client not yet in this campaign). */
export async function enrollProspects(workspaceId: string, campaignId: string, prospectIds?: string[]) {
  const c = await getCampaign(workspaceId, campaignId);
  const already = d().select({ id: schema.enrollments.prospectId }).from(schema.enrollments).where(eq(schema.enrollments.campaignId, c.id));
  const eligible = await d()
    .select({ id: schema.prospects.id })
    .from(schema.prospects)
    .where(
      and(
        eq(schema.prospects.clientId, c.clientId),
        inArray(schema.prospects.stage, ["prospect", "contacted"]),
        notInArray(schema.prospects.id, already),
        prospectIds?.length ? inArray(schema.prospects.id, prospectIds) : undefined,
      ),
    );
  if (!eligible.length) return 0;
  await d()
    .insert(schema.enrollments)
    .values(eligible.map((p) => ({ workspaceId, clientId: c.clientId, campaignId: c.id, prospectId: p.id, mailboxId: c.mailboxId })))
    .onConflictDoNothing();
  await logEvent({ workspaceId, clientId: c.clientId, entityType: "campaign", entityId: c.id, type: "campaign.enrolled", payload: { count: eligible.length } });
  return eligible.length;
}

/** Enrollments that still need AI drafts. */
export async function enrollmentsNeedingPrep(campaignId: string, limit = 500) {
  return d()
    .select({ id: schema.enrollments.id })
    .from(schema.enrollments)
    .where(and(eq(schema.enrollments.campaignId, campaignId), needsPrep()))
    .limit(limit);
}

/** Pending, failed, or stuck "researching" for 15+ minutes (a job died mid-way). */
export function needsPrep() {
  return or(
    inArray(schema.enrollments.prepStatus, ["pending", "error"]),
    and(eq(schema.enrollments.prepStatus, "researching"), lt(schema.enrollments.updatedAt, new Date(Date.now() - 15 * 60_000))),
  )!;
}

/**
 * Research + draft the whole sequence for one enrollment and save drafts.
 * Never touches a step whose message is already approved or sent.
 */
export async function prepEnrollment(enrollmentId: string): Promise<boolean> {
  const e = await d().query.enrollments.findFirst({ where: eq(schema.enrollments.id, enrollmentId) });
  if (!e) return false;
  await d().update(schema.enrollments).set({ prepStatus: "researching", prepError: null }).where(eq(schema.enrollments.id, e.id));
  try {
    const [campaign, client, prospect, steps] = await Promise.all([
      d().query.campaigns.findFirst({ where: eq(schema.campaigns.id, e.campaignId) }),
      d().query.clients.findFirst({ where: eq(schema.clients.id, e.clientId) }),
      d().query.prospects.findFirst({ where: eq(schema.prospects.id, e.prospectId) }),
      d().select().from(schema.sequenceSteps).where(eq(schema.sequenceSteps.campaignId, e.campaignId)).orderBy(asc(schema.sequenceSteps.stepNumber)),
    ]);
    if (!campaign || !client || !prospect) throw new Error("Missing campaign, client or prospect");
    if (!steps.length) throw new Error("Campaign has no sequence steps");
    const company = prospect.companyId ? await d().query.companies.findFirst({ where: eq(schema.companies.id, prospect.companyId) }) : null;
    const refused = refusedReason(company?.name, company?.industry);
    if (refused) {
      await stopEnrollment(e, "refused", refused);
      return false;
    }
    const mailbox = e.mailboxId ? await d().query.mailboxes.findFirst({ where: eq(schema.mailboxes.id, e.mailboxId) }) : null;

    // Emails written outside the app (imported with the CSV) win: no AI call, no cost.
    let emails: { step: number; subject: string; body: string }[] | undefined = prospect.research?.preparedEmails;
    if (!emails?.length) {
      if (!config.aiEnabled()) {
        throw new PrepBlocked("No written emails for this prospect. Re-import the CSV with subject1/body1, subject2/body2… columns (or add a Claude API key).");
      }
      await assertUnderCap(e.clientId);
      const website = await fetchSiteText(company?.domain);
      const out = await researchAndDraft({
        client: { name: client.name, website: client.website, offer: client.offer, icp: client.icp },
        campaign: { name: campaign.name, brief: campaign.brief },
        steps,
        prospect: { email: prospect.email, firstName: prospect.firstName, lastName: prospect.lastName, title: prospect.title, linkedinUrl: prospect.linkedinUrl, notes: prospect.research?.summary },
        company,
        senderName: mailbox?.displayName,
        website,
      }, { webSearch: config.aiWebSearch() });
      await recordUsage({ workspaceId: e.workspaceId, clientId: e.clientId, purpose: "draft", model: out.model, usage: out.usage });

      await d()
        .update(schema.prospects)
        .set({
          research: {
            summary: out.research.summary,
            personalizationHooks: out.research.personalizationHooks,
            sources: out.research.sources,
            researchedAt: new Date().toISOString(),
            model: out.model,
            fitScore: out.research.fitScore,
            fitReason: out.research.fitReason,
          },
        })
        .where(eq(schema.prospects.id, prospect.id));
      emails = out.emails;
    }

    const firstSubject = emails.find((x) => x.step === 1)?.subject ?? "";
    for (const step of steps) {
      const email = emails.find((x) => x.step === step.stepNumber);
      if (!email) continue;
      const key = `${e.id}:${step.stepNumber}`;
      const subject = step.stepNumber > 1 && step.sameThread ? `Re: ${firstSubject.replace(/^re:\s*/i, "")}` : email.subject;
      await d()
        .insert(schema.messages)
        .values({
          workspaceId: e.workspaceId, clientId: e.clientId, enrollmentId: e.id, prospectId: prospect.id, mailboxId: e.mailboxId,
          stepNumber: step.stepNumber, direction: "outbound", status: "draft", toEmail: prospect.email,
          subject, bodyText: email.body, idempotencyKey: key,
        })
        .onConflictDoUpdate({
          target: schema.messages.idempotencyKey,
          set: { subject, bodyText: email.body, updatedAt: new Date() },
          setWhere: sql`${schema.messages.status} in ('draft','failed')`,
        });
    }
    await d().update(schema.enrollments).set({ prepStatus: "drafted" }).where(eq(schema.enrollments.id, e.id));
    await checkDrafts(e.id);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await d().update(schema.enrollments).set({ prepStatus: "error", prepError: message.slice(0, 500) }).where(eq(schema.enrollments.id, e.id));
    // Budget or missing copy: retrying won't help, so don't burn job runs on it.
    if (err instanceof PrepBlocked || err instanceof SpendCapReached) return false;
    throw err;
  }
}

/** Below this the prospect doesn't match the ideal customer, so autopilot drops them. */
export const MIN_FIT = 4;

/**
 * Run the automatic checks on an enrollment's fresh drafts.
 *  - Autopilot on: pass = approved and started, fail = handed back to the writer (prepStatus "error" + why).
 *  - Autopilot off: problems show as a warning next to the drafts a person is about to approve.
 */
export async function checkDrafts(enrollmentId: string): Promise<void> {
  const e = await d().query.enrollments.findFirst({ where: eq(schema.enrollments.id, enrollmentId) });
  if (!e || !["pending", "active"].includes(e.status)) return;
  const [campaign, client, prospect, steps, msgs] = await Promise.all([
    d().query.campaigns.findFirst({ where: eq(schema.campaigns.id, e.campaignId) }),
    d().query.clients.findFirst({ where: and(eq(schema.clients.id, e.clientId), eq(schema.clients.workspaceId, e.workspaceId)) }),
    d().query.prospects.findFirst({ where: eq(schema.prospects.id, e.prospectId) }),
    d().select({ n: schema.sequenceSteps.stepNumber }).from(schema.sequenceSteps).where(eq(schema.sequenceSteps.campaignId, e.campaignId)).orderBy(asc(schema.sequenceSteps.stepNumber)),
    d().select().from(schema.messages).where(and(eq(schema.messages.enrollmentId, e.id), eq(schema.messages.direction, "outbound"))),
  ]);
  if (!campaign || !client || !prospect || !msgs.some((m) => m.status === "draft")) return;
  const company = prospect.companyId ? await d().query.companies.findFirst({ where: eq(schema.companies.id, prospect.companyId) }) : null;
  const r = prospect.research;
  const problems = checkEmails({
    emails: msgs.filter((m) => m.stepNumber).map((m) => ({ step: m.stepNumber!, subject: m.subject ?? "", body: m.bodyText ?? "" })).sort((a, b) => a.step - b.step),
    steps: steps.map((s) => s.n),
    avoid: client.offer?.avoid,
    brief: campaign.brief,
    names: [prospect.firstName, prospect.lastName, company?.name],
    facts: JSON.stringify([client.name, client.offer, campaign.brief, r?.summary, r?.personalizationHooks, r?.fitReason, company?.name, company?.sizeRange, prospect.title]),
  });

  if (!client.autopilotAt) {
    await d().update(schema.enrollments).set({ prepError: problems.length ? `Check before you approve: ${problems.join(" ")}`.slice(0, 1000) : null }).where(eq(schema.enrollments.id, e.id));
    return;
  }

  if (r?.halal === false) return stopEnrollment(e, "refused", r.halalReason);
  if (typeof r?.fitScore === "number" && r.fitScore < MIN_FIT) return stopEnrollment(e, "poor_fit", r.fitReason);
  if (r?.halal !== true) problems.push("Say whether the business is halal (research.halal).");
  if (typeof r?.fitScore !== "number") problems.push("Score the fit (research.fitScore).");
  if (!r?.sources?.some((s) => /^https?:\/\/\S+\.\S+/i.test(s.url))) problems.push("Give at least one web page the research came from (research.sources).");
  if (problems.length) {
    await d().update(schema.enrollments).set({ prepStatus: "error", prepError: `Held by the automatic checks: ${problems.join(" ")}`.slice(0, 1000) }).where(eq(schema.enrollments.id, e.id));
    return;
  }

  await d().update(schema.messages).set({ status: "approved" }).where(and(eq(schema.messages.enrollmentId, e.id), eq(schema.messages.status, "draft")));
  await d().update(schema.enrollments).set({ prepError: null }).where(eq(schema.enrollments.id, e.id));
  if (campaign.status === "active") await startApproved(campaign);
  await logEvent({ workspaceId: e.workspaceId, clientId: e.clientId, entityType: "enrollment", entityId: e.id, type: "drafts.auto_approved", actor: "autopilot" });
}

/** Approve every draft in a campaign (operator reviewed them). */
export async function approveAllDrafts(workspaceId: string, campaignId: string) {
  const c = await getCampaign(workspaceId, campaignId);
  const ids = d().select({ id: schema.enrollments.id }).from(schema.enrollments).where(eq(schema.enrollments.campaignId, c.id));
  const res = await d()
    .update(schema.messages)
    .set({ status: "approved" })
    .where(and(inArray(schema.messages.enrollmentId, ids), eq(schema.messages.status, "draft")))
    .returning({ id: schema.messages.id });
  return res.length;
}

/**
 * Approve and launch. Only enrollments with an approved step-1 draft start; their first send is due now
 * (the scheduler still enforces send windows, daily caps and suppression).
 */
export async function launchCampaign(workspaceId: string, campaignId: string, userId: string) {
  const c = await getCampaign(workspaceId, campaignId);
  // Dry run (SENDING_ENABLED=false) can walk the whole sequence without a mailbox.
  if (config.sendingEnabled() && !(await mailboxFor(c))) throw new Error("Connect a sending mailbox for this client first.");
  await d().update(schema.campaigns).set({ status: "active", approvedAt: new Date(), approvedBy: userId }).where(eq(schema.campaigns.id, c.id));
  const started = await startApproved(c);
  await logEvent({ workspaceId, clientId: c.clientId, entityType: "campaign", entityId: c.id, type: "campaign.launched", actor: userId, payload: { started } });
  return started;
}

type Campaign = typeof schema.campaigns.$inferSelect;

async function mailboxFor(c: Campaign): Promise<string | null> {
  if (c.mailboxId) return c.mailboxId;
  const mb = await d().query.mailboxes.findFirst({
    where: and(eq(schema.mailboxes.clientId, c.clientId), eq(schema.mailboxes.workspaceId, c.workspaceId), inArray(schema.mailboxes.status, ["active", "warming"])),
  });
  return mb?.id ?? null;
}

/** Start every pending enrollment whose first email is approved. Picks up a mailbox connected since the campaign began. */
async function startApproved(c: Campaign): Promise<number> {
  const mailboxId = await mailboxFor(c);
  if (mailboxId) {
    if (!c.mailboxId) await d().update(schema.campaigns).set({ mailboxId }).where(eq(schema.campaigns.id, c.id));
    await d().update(schema.enrollments).set({ mailboxId }).where(and(eq(schema.enrollments.campaignId, c.id), isNull(schema.enrollments.mailboxId)));
    const campaignEnrollments = d().select({ id: schema.enrollments.id }).from(schema.enrollments).where(eq(schema.enrollments.campaignId, c.id));
    await d().update(schema.messages).set({ mailboxId }).where(and(inArray(schema.messages.enrollmentId, campaignEnrollments), isNull(schema.messages.mailboxId)));
  }

  const ready = await d()
    .select({ id: schema.enrollments.id })
    .from(schema.enrollments)
    .innerJoin(schema.messages, eq(schema.messages.idempotencyKey, sql`${schema.enrollments.id}::text || ':1'`))
    .where(and(eq(schema.enrollments.campaignId, c.id), eq(schema.enrollments.status, "pending"), eq(schema.messages.status, "approved")));
  if (ready.length) {
    await d()
      .update(schema.enrollments)
      .set({ status: "active", nextSendAt: new Date() })
      .where(inArray(schema.enrollments.id, ready.map((r) => r.id)));
  }
  return ready.length;
}

export async function pauseCampaign(workspaceId: string, campaignId: string) {
  const c = await getCampaign(workspaceId, campaignId);
  await d().update(schema.campaigns).set({ status: "paused" }).where(eq(schema.campaigns.id, c.id));
}

/**
 * Undo a dry run before going live: simulated emails go back to approved, prospects back to the start,
 * campaign paused so the next "Launch" sends for real from step 1. Replied/stopped enrollments are left alone.
 */
export async function resetDryRun(workspaceId: string, campaignId: string) {
  const c = await getCampaign(workspaceId, campaignId);
  const ids = d().select({ id: schema.enrollments.id }).from(schema.enrollments).where(eq(schema.enrollments.campaignId, c.id));
  const reset = await d()
    .update(schema.messages)
    .set({ status: "approved" })
    .where(and(inArray(schema.messages.enrollmentId, ids), eq(schema.messages.status, "simulated")))
    .returning({ enrollmentId: schema.messages.enrollmentId });
  const touched = [...new Set(reset.map((r) => r.enrollmentId).filter((x): x is string => Boolean(x)))];
  if (touched.length) {
    await d()
      .update(schema.enrollments)
      .set({ status: "pending", currentStep: 0, nextSendAt: null })
      .where(and(inArray(schema.enrollments.id, touched), inArray(schema.enrollments.status, ["active", "completed", "pending"])));
  }
  await d().update(schema.campaigns).set({ status: "paused" }).where(eq(schema.campaigns.id, c.id));
  await logEvent({ workspaceId, clientId: c.clientId, entityType: "campaign", entityId: c.id, type: "campaign.dry_run_reset", payload: { emails: reset.length } });
  return { emails: reset.length, prospects: touched.length };
}
