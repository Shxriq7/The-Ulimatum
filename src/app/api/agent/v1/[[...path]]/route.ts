import type { NextRequest } from "next/server";
import {
  authenticateAgent, agentContext, agentProspectsNeedingDrafts, agentSubmitDraft, agentRepliesNeedingLabels, agentLabelReply, agentImportProspects, agentPause,
  DraftSubmission, LabelSubmission, PauseSubmission, type AgentScope,
} from "@/server/modules/agent";

/**
 * Chat connection API, one client per key. Send `Authorization: Bearer ult_...`.
 *   GET  /api/agent/v1                      → this help
 *   GET  /api/agent/v1/context              → autopilot state, client offer, ICP, campaigns, writing rules
 *   GET  /api/agent/v1/prospects?limit=25   → enrolled prospects that need research + emails
 *   POST /api/agent/v1/drafts               → { enrollmentId, research?, emails: [{ step, subject, body }] }
 *   GET  /api/agent/v1/replies?limit=25     → replies that still need a label
 *   POST /api/agent/v1/replies/{id}/label   → { label, reasoning, suggestedReply }
 *   POST /api/agent/v1/prospects/import     → text/csv body, same columns as the console import
 *   POST /api/agent/v1/pause                → { reason } stops all of this client's emails until the operator resumes
 */
const HELP = {
  service: "the-ultimatum agent api v1",
  auth: "Authorization: Bearer <client key from Ops → Clients → client → Chat connection>",
  endpoints: [
    "GET /api/agent/v1/context",
    "GET /api/agent/v1/prospects?limit=25",
    "POST /api/agent/v1/drafts {enrollmentId, research?, emails:[{step,subject,body}]}",
    "GET /api/agent/v1/replies?limit=25",
    "POST /api/agent/v1/replies/{messageId}/label {label, reasoning, suggestedReply}",
    "POST /api/agent/v1/prospects/import (text/csv)",
    "POST /api/agent/v1/pause {reason}",
  ],
  labels: ["interested", "question", "not_now", "not_interested", "unsubscribe", "out_of_office", "bounce", "wrong_person", "other"],
  note: "On autopilot, emails that pass the automatic checks are approved and sent on schedule. Otherwise they wait for a person in the console.",
};

type Ctx = RouteContext<"/api/agent/v1/[[...path]]">;

async function scope(req: NextRequest): Promise<AgentScope | Response> {
  const s = await authenticateAgent(req.headers.get("authorization"));
  return s ?? Response.json({ error: "Missing or invalid key" }, { status: 401 });
}

function fail(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const status = /not found/i.test(message) ? 404 : 400;
  return Response.json({ error: message }, { status });
}

const limitOf = (req: NextRequest) => Number(req.nextUrl.searchParams.get("limit") ?? 25) || 25;

export async function GET(req: NextRequest, ctx: Ctx) {
  const path = (await ctx.params).path ?? [];
  if (path.length === 0) return Response.json(HELP);
  const s = await scope(req);
  if (s instanceof Response) return s;
  try {
    switch (path.join("/")) {
      case "context":
        return Response.json(await agentContext(s));
      case "prospects":
        return Response.json({ prospects: await agentProspectsNeedingDrafts(s, limitOf(req)) });
      case "replies":
        return Response.json({ replies: await agentRepliesNeedingLabels(s, limitOf(req)) });
      default:
        return Response.json({ error: "Unknown endpoint", help: HELP }, { status: 404 });
    }
  } catch (err) {
    return fail(err);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const path = (await ctx.params).path ?? [];
  const s = await scope(req);
  if (s instanceof Response) return s;
  try {
    if (path.join("/") === "drafts") {
      const body = await req.json();
      const items = Array.isArray(body) ? body : [body];
      if (items.length > 25) throw new Error("Send at most 25 drafts per request");
      const results = [];
      for (const item of items) {
        const parsed = DraftSubmission.safeParse(item);
        if (!parsed.success) {
          results.push({ enrollmentId: item?.enrollmentId ?? null, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
          continue;
        }
        try {
          results.push(await agentSubmitDraft(s, parsed.data));
        } catch (err) {
          results.push({ enrollmentId: parsed.data.enrollmentId, error: err instanceof Error ? err.message : String(err) });
        }
      }
      return Response.json({ results });
    }
    if (path.length === 3 && path[0] === "replies" && path[2] === "label") {
      const parsed = LabelSubmission.safeParse(await req.json());
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
      return Response.json(await agentLabelReply(s, path[1], parsed.data));
    }
    if (path.join("/") === "prospects/import") {
      return Response.json(await agentImportProspects(s, await req.text()));
    }
    if (path.join("/") === "pause") {
      const parsed = PauseSubmission.safeParse(await req.json());
      if (!parsed.success) throw new Error("Give a reason of 5 to 500 characters");
      return Response.json(await agentPause(s, parsed.data.reason));
    }
    return Response.json({ error: "Unknown endpoint", help: HELP }, { status: 404 });
  } catch (err) {
    return fail(err);
  }
}
