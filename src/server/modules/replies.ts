import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { emailAddress, type InboundMessage } from "@/server/integrations/gmail/client";
import type { ReplyClassification } from "@/server/integrations/ai/classify-reply";
import { suppress } from "./suppression";
import { logEvent } from "./events";
import { notifyNewOpportunity } from "./notifications";

type Mailbox = typeof schema.mailboxes.$inferSelect;

/**
 * Store an inbound email if it belongs to one of our outreach threads.
 * Stops the sequence immediately (before classification) so no follow-up goes out to someone who replied.
 * Returns the stored message id, or null if it's unrelated mail.
 */
export async function ingestInbound(mailbox: Mailbox, msg: InboundMessage): Promise<string | null> {
  const d = db();
  const enrollment = await d.query.enrollments.findFirst({
    where: and(eq(schema.enrollments.mailboxId, mailbox.id), eq(schema.enrollments.gmailThreadId, msg.gmailThreadId)),
  });
  if (!enrollment) return null;

  const inserted = await d
    .insert(schema.messages)
    .values({
      workspaceId: mailbox.workspaceId,
      clientId: mailbox.clientId,
      enrollmentId: enrollment.id,
      prospectId: enrollment.prospectId,
      mailboxId: mailbox.id,
      direction: "inbound",
      status: "received",
      fromEmail: emailAddress(msg.from),
      toEmail: emailAddress(msg.to),
      subject: msg.subject,
      bodyText: msg.bodyText,
      gmailMessageId: msg.gmailMessageId,
      gmailThreadId: msg.gmailThreadId,
      rfcMessageId: msg.headers["message-id"],
      receivedAt: msg.receivedAt,
    })
    .onConflictDoNothing()
    .returning({ id: schema.messages.id });
  if (inserted.length === 0) return null; // already ingested

  const campaign = await d.query.campaigns.findFirst({ where: eq(schema.campaigns.id, enrollment.campaignId) });
  if (campaign?.stopOnReply !== false) {
    await d.update(schema.enrollments).set({ status: "replied", nextSendAt: null }).where(eq(schema.enrollments.id, enrollment.id));
  }
  await d.update(schema.prospects).set({ stage: "respondent" }).where(eq(schema.prospects.id, enrollment.prospectId));
  await logEvent({ workspaceId: mailbox.workspaceId, clientId: mailbox.clientId, entityType: "message", entityId: inserted[0].id, type: "reply.received" });
  return inserted[0].id;
}

/** Context the classifier needs: the reply plus the last email we sent in that thread. */
export async function replyContext(messageId: string) {
  const d = db();
  const reply = await d.query.messages.findFirst({ where: eq(schema.messages.id, messageId) });
  if (!reply) throw new Error(`message ${messageId} not found`);
  const original = reply.gmailThreadId
    ? await d.query.messages.findFirst({
        where: and(eq(schema.messages.gmailThreadId, reply.gmailThreadId), eq(schema.messages.direction, "outbound")),
        orderBy: [desc(schema.messages.sentAt)],
      })
    : undefined;
  const client = await d.query.clients.findFirst({ where: eq(schema.clients.id, reply.clientId) });
  return { reply, original, client };
}

const STAGE_BY_LABEL: Partial<Record<ReplyClassification["label"], typeof schema.prospects.$inferSelect.stage>> = {
  interested: "interested",
  not_interested: "not_interested",
  unsubscribe: "unsubscribed",
  bounce: "bounced",
};

/** Persist the classification and apply its consequences. Returns the opportunity id if one was created. */
export async function applyClassification(messageId: string, c: ReplyClassification & { model: string }) {
  const d = db();
  const reply = await d.query.messages.findFirst({ where: eq(schema.messages.id, messageId) });
  if (!reply?.prospectId) return null;

  await d.insert(schema.replyClassifications).values({
    workspaceId: reply.workspaceId,
    messageId,
    label: c.label,
    confidence: c.confidence,
    reasoning: c.reasoning,
    suggestedReply: c.suggestedReply,
    classifiedBy: c.model,
  });

  const stage = STAGE_BY_LABEL[c.label];
  if (stage) await d.update(schema.prospects).set({ stage }).where(eq(schema.prospects.id, reply.prospectId));

  if (c.label === "unsubscribe" || c.label === "bounce") {
    const prospect = await d.query.prospects.findFirst({ where: eq(schema.prospects.id, reply.prospectId) });
    // A bounce notice comes from mailer-daemon, so block the address we wrote to. An opt-out may come from a colleague's
    // address: block that one as well.
    const emails = new Set([prospect?.email, c.label === "unsubscribe" ? reply.fromEmail : null].filter((x): x is string => Boolean(x)));
    for (const email of emails) {
      await suppress({
        workspaceId: reply.workspaceId,
        clientId: c.label === "bounce" ? null : reply.clientId,
        email,
        reason: c.label === "bounce" ? "bounce" : "unsubscribe",
        note: `auto from message ${messageId}`,
      });
    }
  }

  if (c.label === "interested" || c.label === "question") {
    const [opp] = await d
      .insert(schema.opportunities)
      .values({ workspaceId: reply.workspaceId, clientId: reply.clientId, prospectId: reply.prospectId, sourceMessageId: messageId, stage: "interested" })
      .onConflictDoNothing()
      .returning({ id: schema.opportunities.id });
    await logEvent({ workspaceId: reply.workspaceId, clientId: reply.clientId, entityType: "message", entityId: messageId, type: "reply.needs_human", payload: { label: c.label } });
    await notifyNewOpportunity({ workspaceId: reply.workspaceId, clientId: reply.clientId, prospectId: reply.prospectId, question: c.label === "question" });
    return opp?.id ?? null;
  }
  return null;
}

/**
 * Operator replies to a prospect from the console, in the same Gmail thread.
 * Manual replies are allowed even when SENDING_ENABLED is false: a human wrote and clicked send.
 */
export async function sendManualReply(workspaceId: string, inboundMessageId: string, body: string, userId: string) {
  const { gmailFor, sendEmail } = await import("@/server/integrations/gmail/client");
  const { withSignature } = await import("./sending");
  const d = db();
  const inbound = await d.query.messages.findFirst({
    where: and(eq(schema.messages.id, inboundMessageId), eq(schema.messages.workspaceId, workspaceId)),
  });
  if (!inbound?.mailboxId || !inbound.fromEmail) throw new Error("Reply target not found");
  const mailbox = await d.query.mailboxes.findFirst({ where: eq(schema.mailboxes.id, inbound.mailboxId) });
  if (!mailbox?.encryptedRefreshToken) throw new Error("Mailbox is not connected");

  const subject = inbound.subject?.toLowerCase().startsWith("re:") ? inbound.subject : `Re: ${inbound.subject ?? ""}`;
  const result = await sendEmail(
    gmailFor(mailbox.encryptedRefreshToken),
    { from: mailbox.email, fromName: mailbox.displayName ?? undefined, to: inbound.fromEmail, subject, text: withSignature(body, mailbox.signatureHtml), inReplyTo: inbound.rfcMessageId ?? undefined },
    inbound.gmailThreadId ?? undefined,
  );
  await d.insert(schema.messages).values({
    workspaceId, clientId: inbound.clientId, enrollmentId: inbound.enrollmentId, prospectId: inbound.prospectId, mailboxId: mailbox.id,
    direction: "outbound", status: "sent", fromEmail: mailbox.email, toEmail: inbound.fromEmail, subject, bodyText: body, sentAt: new Date(),
    ...result,
  });
  await logEvent({ workspaceId, clientId: inbound.clientId, entityType: "message", entityId: inbound.id, type: "reply.sent_manual", actor: userId });
}
