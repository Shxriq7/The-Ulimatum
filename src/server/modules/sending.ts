import "server-only";
import { and, eq, gte, sql, count } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { config } from "@/lib/env";
import { gmailFor, sendEmail } from "@/server/integrations/gmail/client";
import { isSuppressed } from "./suppression";
import { isInSendWindow, addDays } from "./schedule";
import { logEvent } from "./events";

export type SendResult =
  | { status: "sent"; messageId: string }
  | { status: "skipped"; reason: string }
  | { status: "deferred"; reason: string }
  | { status: "uncertain"; messageId: string; error: string };

/**
 * Sends the next step for one enrollment. Safe to call repeatedly:
 *  - idempotency key (enrollment:step) prevents double sends,
 *  - an errored Gmail call marks the message "uncertain" and is NEVER auto-retried.
 * Uses the pre-approved personalised draft if one exists; AI is not called here.
 */
export async function sendNextStep(enrollmentId: string): Promise<SendResult> {
  const d = db();
  const e = await d.query.enrollments.findFirst({ where: eq(schema.enrollments.id, enrollmentId) });
  if (!e || e.status !== "active") return { status: "skipped", reason: "enrollment not active" };

  const campaign = await d.query.campaigns.findFirst({ where: eq(schema.campaigns.id, e.campaignId) });
  if (!campaign || campaign.status !== "active" || !campaign.approvedAt) return { status: "skipped", reason: "campaign not active/approved" };

  const stepNumber = e.currentStep + 1;
  const step = await d.query.sequenceSteps.findFirst({
    where: and(eq(schema.sequenceSteps.campaignId, e.campaignId), eq(schema.sequenceSteps.stepNumber, stepNumber)),
  });
  if (!step) {
    await d.update(schema.enrollments).set({ status: "completed", nextSendAt: null }).where(eq(schema.enrollments.id, e.id));
    return { status: "skipped", reason: "sequence finished" };
  }

  const mailbox = e.mailboxId ? await d.query.mailboxes.findFirst({ where: eq(schema.mailboxes.id, e.mailboxId) }) : undefined;
  if (!mailbox || !["active", "warming"].includes(mailbox.status) || !mailbox.encryptedRefreshToken)
    return { status: "deferred", reason: "mailbox not ready" };

  const now = new Date();
  if (!isInSendWindow(now, mailbox.timezone, mailbox.sendWindowStartHour, mailbox.sendWindowEndHour))
    return { status: "deferred", reason: "outside send window" };

  const since24h = new Date(now.getTime() - 24 * 3_600_000);
  const [{ sentToday }] = await d
    .select({ sentToday: count() })
    .from(schema.messages)
    .where(and(eq(schema.messages.mailboxId, mailbox.id), eq(schema.messages.direction, "outbound"), gte(schema.messages.sentAt, since24h)));
  if (sentToday >= mailbox.dailySendLimit) return { status: "deferred", reason: "daily limit reached" };

  const prospect = await d.query.prospects.findFirst({ where: eq(schema.prospects.id, e.prospectId) });
  if (!prospect) return { status: "skipped", reason: "prospect missing" };
  if (await isSuppressed(e.workspaceId, e.clientId, prospect.email)) {
    await d.update(schema.enrollments).set({ status: "stopped", stoppedReason: "suppressed", nextSendAt: null }).where(eq(schema.enrollments.id, e.id));
    return { status: "skipped", reason: "suppressed" };
  }

  // Find the approved personalised draft for this step (created during campaign prep).
  const idempotencyKey = `${e.id}:${stepNumber}`;
  const draft = await d.query.messages.findFirst({ where: eq(schema.messages.idempotencyKey, idempotencyKey) });
  if (!draft) return { status: "deferred", reason: "no draft for step" };
  if (draft.status === "sent" || draft.status === "sending" || draft.status === "uncertain")
    return { status: "skipped", reason: `already ${draft.status}` };
  if (draft.status !== "approved") return { status: "deferred", reason: "draft not approved" };

  if (!config.sendingEnabled()) {
    await logEvent({ workspaceId: e.workspaceId, clientId: e.clientId, entityType: "message", entityId: draft.id, type: "send.dry_run" });
    return { status: "deferred", reason: "SENDING_ENABLED is false (dry run)" };
  }

  // Claim the draft atomically so two workers can't both send it.
  const claimed = await d
    .update(schema.messages)
    .set({ status: "sending" })
    .where(and(eq(schema.messages.id, draft.id), eq(schema.messages.status, "approved")))
    .returning({ id: schema.messages.id });
  if (claimed.length === 0) return { status: "skipped", reason: "claimed by another worker" };

  const previous = step.sameThread && e.gmailThreadId
    ? await d.query.messages.findFirst({
        where: and(eq(schema.messages.enrollmentId, e.id), eq(schema.messages.direction, "outbound"), eq(schema.messages.status, "sent")),
        orderBy: (m, { desc }) => [desc(m.sentAt)],
      })
    : undefined;

  try {
    const result = await sendEmail(
      gmailFor(mailbox.encryptedRefreshToken),
      {
        from: mailbox.email,
        fromName: mailbox.displayName ?? undefined,
        to: prospect.email,
        subject: draft.subject ?? step.subjectTemplate ?? "",
        text: withSignature(draft.bodyText ?? "", mailbox.signatureHtml),
        html: draft.bodyHtml ?? undefined,
        inReplyTo: previous?.rfcMessageId ?? undefined,
      },
      previous ? e.gmailThreadId ?? undefined : undefined,
    );

    await d.transaction(async (tx) => {
      await tx.update(schema.messages).set({ status: "sent", sentAt: now, fromEmail: mailbox.email, toEmail: prospect.email, ...result }).where(eq(schema.messages.id, draft.id));
      const nextStep = await tx.query.sequenceSteps.findFirst({
        where: and(eq(schema.sequenceSteps.campaignId, e.campaignId), eq(schema.sequenceSteps.stepNumber, stepNumber + 1)),
      });
      await tx
        .update(schema.enrollments)
        .set({
          currentStep: stepNumber,
          gmailThreadId: e.gmailThreadId ?? result.gmailThreadId,
          nextSendAt: nextStep ? addDays(now, nextStep.delayDays) : null,
          status: nextStep ? "active" : "completed",
        })
        .where(eq(schema.enrollments.id, e.id));
      await tx
        .update(schema.prospects)
        .set({ stage: sql`CASE WHEN ${schema.prospects.stage} = 'prospect' THEN 'contacted'::prospect_stage ELSE ${schema.prospects.stage} END` })
        .where(eq(schema.prospects.id, prospect.id));
    });
    await logEvent({ workspaceId: e.workspaceId, clientId: e.clientId, entityType: "message", entityId: draft.id, type: "email.sent", payload: { step: stepNumber } });
    return { status: "sent", messageId: draft.id };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    // Gmail may or may not have accepted it. Don't guess: park it for a human.
    await d.update(schema.messages).set({ status: "uncertain", error }).where(eq(schema.messages.id, draft.id));
    await logEvent({ workspaceId: e.workspaceId, clientId: e.clientId, entityType: "message", entityId: draft.id, type: "email.uncertain", payload: { error } });
    return { status: "uncertain", messageId: draft.id, error };
  }
}

/** Signature is stored as plain text on the mailbox and appended at send time (never by the AI). */
export function withSignature(body: string, signature?: string | null) {
  return signature?.trim() ? `${body.trimEnd()}\n\n${signature.trim()}` : body;
}
