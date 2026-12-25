import type { NextRequest } from "next/server";
import { requireOperator, assertClientInWorkspace } from "@/server/auth/session";
import { agentProspectsNeedingDrafts } from "@/server/modules/agent";

/** CSV fallback for the chat connection: prospects that need emails, with empty subject/body columns to fill and re-import. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/ops/clients/[id]/export">) {
  const { workspaceId } = await requireOperator();
  const { id } = await ctx.params;
  await assertClientInWorkspace(id, workspaceId);
  const rows = await agentProspectsNeedingDrafts({ workspaceId, clientId: id, keyId: "console" }, 100);
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n;\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["email", "first name", "last name", "title", "company", "website", "industry", "city", "notes", "campaign", "subject1", "body1", "subject2", "body2", "subject3", "body3"];
  const lines = rows.map((r) =>
    [r.prospect.email, r.prospect.firstName, r.prospect.lastName, r.prospect.title, r.company?.name, r.company?.domain, r.company?.industry, r.company?.city, r.prospect.notes, r.campaign, "", "", "", "", "", ""].map(esc).join(","),
  );
  return new Response([header.join(","), ...lines].join("\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="prospects-needing-emails.csv"`, "cache-control": "no-store" },
  });
}
