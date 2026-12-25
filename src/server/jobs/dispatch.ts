import "server-only";
import { after } from "next/server";
import { config } from "@/lib/env";
import { inngest, prepRequested } from "./client";
import { prepEnrollment } from "@/server/modules/campaigns";

/**
 * Queue AI prep for enrollments. Uses Inngest when it's connected; otherwise runs a small batch
 * right after the response (so the app is usable before Inngest is set up).
 */
export async function queuePrep(enrollmentIds: string[]): Promise<{ mode: "queued" | "inline"; count: number }> {
  if (!enrollmentIds.length) return { mode: "queued", count: 0 };
  if (config.inngestReady()) {
    await inngest.send(enrollmentIds.map((id) => prepRequested.create({ enrollmentId: id }, { id: `prep-${id}-${Date.now()}` })));
    return { mode: "queued", count: enrollmentIds.length };
  }
  const batch = enrollmentIds.slice(0, 5);
  after(async () => {
    for (const id of batch) {
      try {
        await prepEnrollment(id);
      } catch (err) {
        console.error("[prep] inline failed", id, err);
      }
    }
  });
  return { mode: "inline", count: batch.length };
}
