import { eq, inArray } from "drizzle-orm";
import { cron, NonRetriableError } from "inngest";
import { inngest, mailboxSyncRequested, replyReceived, humanAttentionNeeded } from "../client";
import { db, schema } from "@/server/db";
import { fetchNewInbound, gmailFor } from "@/server/integrations/gmail/client";
import { classifyReply } from "@/server/integrations/ai/classify-reply";
import { ingestInbound, replyContext, applyClassification } from "@/server/modules/replies";
import { logEvent } from "@/server/modules/events";
import { classifyByRules, NEEDS_HUMAN } from "@/server/modules/reply-rules";
import { config } from "@/lib/env";
import { assertUnderCap, recordUsage } from "@/server/modules/ai-usage";

/** Every 10 min, 07:00-22:59 Dubai. Budget: ~6k executions/mo + ~4.5k per mailbox. Overnight replies are caught at 07:00. */
export const scheduleMailboxSync = inngest.createFunction(
  { id: "schedule-mailbox-sync", triggers: [cron("TZ=Asia/Dubai */10 7-22 * * *")] },
  async ({ step }) => {
    const boxes = await step.run("list-mailboxes", () =>
      db().select({ id: schema.mailboxes.id }).from(schema.mailboxes).where(inArray(schema.mailboxes.status, ["active", "warming"])),
    );
    if (boxes.length) await step.sendEvent("fan-out", boxes.map((b) => mailboxSyncRequested.create({ mailboxId: b.id })));
    return { mailboxes: boxes.length };
  },
);

/** Pull new inbound mail for one mailbox, store replies to our threads, emit reply/received. */
export const syncMailbox = inngest.createFunction(
  { id: "sync-mailbox", triggers: [mailboxSyncRequested], concurrency: { key: "event.data.mailboxId", limit: 1 } },
  async ({ event, step }) => {
    const replyIds = await step.run("fetch-and-ingest", async () => {
      const mailbox = await db().query.mailboxes.findFirst({ where: eq(schema.mailboxes.id, event.data.mailboxId) });
      if (!mailbox?.encryptedRefreshToken) throw new NonRetriableError("mailbox not connected");
      let result;
      try {
        result = await fetchNewInbound(gmailFor(mailbox.encryptedRefreshToken), mailbox.gmailHistoryId);
      } catch (err) {
        // Gmail returns 404 when the history cursor is too old: reset and continue from "now".
        if ((err as { code?: number }).code === 404) result = await fetchNewInbound(gmailFor(mailbox.encryptedRefreshToken), null);
        else {
          await db().update(schema.mailboxes).set({ lastError: String(err) }).where(eq(schema.mailboxes.id, mailbox.id));
          throw err;
        }
      }
      const ids: string[] = [];
      for (const m of result.messages) {
        const id = await ingestInbound(mailbox, m);
        if (id) ids.push(id);
      }
      await db()
        .update(schema.mailboxes)
        .set({ gmailHistoryId: result.historyId, lastSyncedAt: new Date(), lastError: null })
        .where(eq(schema.mailboxes.id, mailbox.id));
      return ids;
    });
    if (replyIds.length) await step.sendEvent("classify", replyIds.map((messageId) => replyReceived.create({ messageId })));
    return { replies: replyIds.length };
  },
);

/** The money function: decide if a reply is a lead, update the funnel, alert a human. */
export const classifyInboundReply = inngest.createFunction(
  { id: "classify-reply", triggers: [replyReceived], concurrency: { limit: 5 } },
  async ({ event, step }) => {
    const result = await step.run("classify", async () => {
      const { reply, original, client } = await replyContext(event.data.messageId);
      // Obvious cases (bounce, out-of-office, unsubscribe) are free; the rest go to Claude if a key is set, else to you.
      const byRule = classifyByRules({ fromEmail: reply.fromEmail, subject: reply.subject, replyBody: reply.bodyText ?? "" });
      if (byRule) return byRule;
      if (!config.aiEnabled()) return NEEDS_HUMAN;
      try {
        await assertUnderCap(reply.clientId);
      } catch {
        return { ...NEEDS_HUMAN, reasoning: "AI budget used up this month: label it yourself." };
      }
      const c = await classifyReply({
        originalSubject: original?.subject,
        originalBody: original?.bodyText,
        replyBody: reply.bodyText ?? "",
        clientOffer: client?.offer?.summary,
      });
      if (c.usage) await recordUsage({ workspaceId: reply.workspaceId, clientId: reply.clientId, purpose: "classify", model: c.model, usage: c.usage });
      const rest = { ...c };
      delete rest.usage;
      return rest;
    });
    const opportunityId = await step.run("apply", () => applyClassification(event.data.messageId, result));
    if (result.label === "interested" || result.label === "question" || result.model === "rules" && result.label === "other") {
      await step.sendEvent("alert", humanAttentionNeeded.create({ messageId: event.data.messageId, label: result.label, opportunityId }));
    }
    return result;
  },
);

/**
 * Speed-to-lead alert. v1 = audit event + log (shows in the ops console "Needs reply" list).
 * Next: email/WhatsApp/Slack push to the operator. Replying within 5 minutes is the whole game.
 */
export const alertHuman = inngest.createFunction(
  { id: "alert-human", triggers: [humanAttentionNeeded] },
  async ({ event, step }) => {
    await step.run("log", async () => {
      const msg = await db().query.messages.findFirst({ where: eq(schema.messages.id, event.data.messageId) });
      if (msg) await logEvent({ workspaceId: msg.workspaceId, clientId: msg.clientId, entityType: "message", entityId: msg.id, type: "alert.human", payload: event.data });
      console.info(`[ALERT] ${event.data.label} reply on message ${event.data.messageId}`);
    });
  },
);
