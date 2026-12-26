import { and, eq, lte, inArray, notInArray } from "drizzle-orm";
import { cron } from "inngest";
import { inngest, sendStepDue } from "../client";
import { db, schema } from "@/server/db";
import { sendNextStep } from "@/server/modules/sending";
import { config } from "@/lib/env";

/**
 * Every 10 min, Dubai business hours, Mon-Fri (keeps us well inside Inngest free tier: 50k executions/mo).
 * Widen the cron when clients in other timezones come on board; per-mailbox windows are still enforced in sendNextStep.
 * Finds enrollments whose next step is due and fans out one event each.
 */
export const dispatchDueSends = inngest.createFunction(
  { id: "dispatch-due-sends", triggers: [cron("TZ=Asia/Dubai */10 9-17 * * 1-5")] },
  async ({ step }) => {
    const due = await step.run("find-due", async () =>
      db()
        .select({ id: schema.enrollments.id, mailboxId: schema.enrollments.mailboxId, step: schema.enrollments.currentStep })
        .from(schema.enrollments)
        .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.enrollments.campaignId))
        .innerJoin(schema.clients, eq(schema.clients.id, schema.enrollments.clientId))
        .where(and(eq(schema.enrollments.status, "active"), lte(schema.enrollments.nextSendAt, new Date()), inArray(schema.campaigns.status, ["active"]), notInArray(schema.clients.status, ["paused", "churned"])))
        .orderBy(schema.enrollments.nextSendAt)
        .limit(500),
    );
    // A mailbox sends at most 1 per 4 min, so only queue what it can send before the next run (10 min).
    // Event ids dedupe repeats for the same enrollment+step within 24h.
    const perMailbox = new Map<string, number>();
    const events = due
      .filter((r) => {
        // No mailbox only makes sense in a dry run; those share one pacing lane.
        if (!r.mailboxId && config.sendingEnabled()) return false;
        const lane = r.mailboxId ?? "dry-run";
        const n = perMailbox.get(lane) ?? 0;
        perMailbox.set(lane, n + 1);
        return n < (r.mailboxId ? 3 : 25);
      })
      .map((r) => sendStepDue.create({ enrollmentId: r.id, mailboxId: r.mailboxId ?? "dry-run" }, { id: `send-${r.id}-${r.step + 1}` }));
    if (events.length) await step.sendEvent("fan-out", events);
    return { dispatched: events.length };
  },
);

/**
 * Sends one email. Concurrency 1 per mailbox + throttle = human-like pacing and no quota spikes.
 * retries: 0 on purpose — a failed send is parked as "uncertain" for a human, never blindly retried.
 */
export const sendStep = inngest.createFunction(
  {
    id: "send-step",
    triggers: [sendStepDue],
    retries: 0,
    concurrency: { key: "event.data.mailboxId", limit: 1 },
    throttle: { key: "event.data.mailboxId", limit: 1, period: "4m" },
  },
  async ({ event, step }) => step.run("send", () => sendNextStep(event.data.enrollmentId)),
);
