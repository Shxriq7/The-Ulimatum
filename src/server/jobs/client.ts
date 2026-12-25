import { Inngest, eventType } from "inngest";
import { z } from "zod";

export const inngest = new Inngest({ id: "the-ultimatum" });

// ---- Typed events (the contract between producers and background functions) ----
export const sendStepDue = eventType("outreach/step.due", { schema: z.object({ enrollmentId: z.uuid(), mailboxId: z.string() }) });
export const mailboxSyncRequested = eventType("mailbox/sync.requested", { schema: z.object({ mailboxId: z.uuid() }) });
export const replyReceived = eventType("reply/received", { schema: z.object({ messageId: z.uuid() }) });
export const humanAttentionNeeded = eventType("reply/needs-human", {
  schema: z.object({ messageId: z.uuid(), label: z.string(), opportunityId: z.uuid().nullable() }),
});
export const prepRequested = eventType("campaign/prep.requested", { schema: z.object({ enrollmentId: z.uuid() }) });
