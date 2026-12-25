import { inngest, prepRequested } from "../client";
import { prepEnrollment } from "@/server/modules/campaigns";

/** AI research + drafting, one prospect per run, 3 in parallel (keeps API rate limits and cost visible). */
export const prepProspect = inngest.createFunction(
  { id: "prep-prospect", triggers: [prepRequested], concurrency: { limit: 3 }, retries: 2 },
  async ({ event, step }) => {
    await step.run("research-and-draft", () => prepEnrollment(event.data.enrollmentId));
  },
);
