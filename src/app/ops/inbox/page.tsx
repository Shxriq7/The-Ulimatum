import type { Metadata } from "next";
import { and, desc, eq, inArray } from "drizzle-orm";
import { requireOperator } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { StageBadge } from "@/components/stage-badge";
import { replyToProspect, setOpportunityStage, overrideLabel } from "../actions";

export const metadata: Metadata = { title: "Inbox" };

const LABELS = ["interested", "question", "not_now", "not_interested", "unsubscribe", "out_of_office", "bounce", "wrong_person", "other"];
const STAGES = ["interested", "qualified", "meeting_booked", "proposal", "won", "lost"];
const PRIORITY: Record<string, number> = { interested: 0, question: 1, not_now: 2, wrong_person: 3, other: 4 };

export default async function InboxPage({ searchParams }: PageProps<"/ops/inbox">) {
  const { workspaceId } = await requireOperator();
  const sp = await searchParams;
  const showAll = sp.all === "1";
  const d = db();

  const inbound = await d
    .select({ m: schema.messages, p: schema.prospects, client: schema.clients.name })
    .from(schema.messages)
    .innerJoin(schema.prospects, eq(schema.prospects.id, schema.messages.prospectId))
    .innerJoin(schema.clients, eq(schema.clients.id, schema.messages.clientId))
    .where(and(eq(schema.messages.workspaceId, workspaceId), eq(schema.messages.direction, "inbound")))
    .orderBy(desc(schema.messages.receivedAt))
    .limit(100);

  const ids = inbound.map((x) => x.m.id);
  const prospectIds = [...new Set(inbound.map((x) => x.p.id))];
  const [labels, opps, outbound] = ids.length
    ? await Promise.all([
        d.select().from(schema.replyClassifications).where(inArray(schema.replyClassifications.messageId, ids)).orderBy(desc(schema.replyClassifications.createdAt)),
        d.select().from(schema.opportunities).where(inArray(schema.opportunities.prospectId, prospectIds)),
        d.select().from(schema.messages).where(and(inArray(schema.messages.prospectId, prospectIds), eq(schema.messages.direction, "outbound"), eq(schema.messages.status, "sent"))).orderBy(desc(schema.messages.sentAt)),
      ])
    : [[], [], []];

  const latestLabel = (id: string) => labels.find((l) => l.messageId === id);
  const items = inbound
    .map((x) => ({ ...x, label: latestLabel(x.m.id), opp: opps.find((o) => o.prospectId === x.p.id) }))
    .filter((x) => showAll || !x.label || x.label.label in PRIORITY)
    .sort((a, b) => (PRIORITY[a.label?.label ?? "other"] ?? 9) - (PRIORITY[b.label?.label ?? "other"] ?? 9));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inbox"
        description="People who are interested come first. Answer them while they still remember you."
        actions={<Button asChild size="sm" variant="outline"><a href={showAll ? "/ops/inbox" : "/ops/inbox?all=1"}>{showAll ? "Hide automatic replies and noes" : "Show everything"}</a></Button>}
      />
      {items.length === 0 && <p className="text-sm text-muted-foreground">No replies yet. They appear here within about 10 minutes of arriving.</p>}
      {items.map(({ m, p, client, label, opp }) => {
        const lastOut = outbound.find((o) => o.prospectId === p.id && o.sentAt && m.receivedAt && o.sentAt > m.receivedAt);
        return (
          <Card key={m.id}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                {[p.firstName, p.lastName].filter(Boolean).join(" ") || p.email}
                <StageBadge value={label?.label ?? "unclassified"} />
                {opp && opp.stage !== label?.label && <StageBadge value={opp.stage} />}
              </CardTitle>
              <CardDescription>
                {client} · {p.title ? `${p.title} · ` : ""}{m.fromEmail} · {m.receivedAt?.toLocaleString("en-GB", { timeZone: "Asia/Dubai" })}
                {label?.reasoning && <span className="block">{label.classifiedBy === "rules" ? "Auto" : label.classifiedBy?.startsWith("human") ? "You" : "AI"}: {label.reasoning}{typeof label.confidence === "number" ? ` (${Math.round(label.confidence * 100)}%)` : ""}</span>}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <p className="whitespace-pre-wrap rounded-lg bg-muted p-4 text-base break-words">{m.bodyText?.slice(0, 2000)}</p>
              {lastOut ? (
                <p className="text-sm font-semibold text-primary">You replied {lastOut.sentAt?.toLocaleString("en-GB", { timeZone: "Asia/Dubai" })}.</p>
              ) : (
                <ActionForm action={replyToProspect}>
                  <input type="hidden" name="messageId" value={m.id} />
                  <Textarea name="body" rows={5} defaultValue={label?.suggestedReply ?? ""} placeholder="Write your reply…" />
                  <div><SubmitButton size="sm">Send reply (same thread)</SubmitButton></div>
                </ActionForm>
              )}
              <div className="flex flex-wrap items-end gap-4 border-t pt-3">
                {opp && (
                  <form action={setOpportunityStage} className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
                    <input type="hidden" name="opportunityId" value={opp.id} />
                    <Select name="stage" defaultValue={opp.stage} className="w-full sm:w-40">{STAGES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</Select>
                    <Input name="notes" placeholder="Qualification notes (client sees these)" defaultValue={opp.qualificationNotes ?? ""} className="w-full sm:w-72" />
                    <Button size="sm" variant="outline">Update opportunity</Button>
                  </form>
                )}
                <form action={overrideLabel} className="flex w-full items-end gap-2 sm:w-auto">
                  <input type="hidden" name="messageId" value={m.id} />
                  <Select name="label" defaultValue={label?.label ?? "other"} className="w-full sm:w-40">{LABELS.map((l) => <option key={l} value={l}>{l.replace("_", " ")}</option>)}</Select>
                  <Button size="sm" variant="ghost">Relabel</Button>
                </form>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
