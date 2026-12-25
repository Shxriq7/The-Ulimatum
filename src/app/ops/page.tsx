import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import { requireOperator } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { config } from "@/lib/env";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StageBadge } from "@/components/stage-badge";
import { resolveUncertain } from "./actions";

export const metadata: Metadata = { title: "Dashboard" };

const FUNNEL = ["prospect", "contacted", "respondent", "interested", "qualified"] as const;

export default async function OpsDashboard() {
  const { workspaceId } = await requireOperator();
  const d = db();
  const since = sevenDaysAgo();

  const [funnel, waiting, sent7, replies7, uncertain, clients] = await Promise.all([
    d.select({ stage: schema.prospects.stage, n: count() }).from(schema.prospects).where(eq(schema.prospects.workspaceId, workspaceId)).groupBy(schema.prospects.stage),
    d.select({ n: count() }).from(schema.opportunities).where(and(eq(schema.opportunities.workspaceId, workspaceId), eq(schema.opportunities.stage, "interested"))),
    d.select({ n: count() }).from(schema.messages).where(and(eq(schema.messages.workspaceId, workspaceId), eq(schema.messages.direction, "outbound"), gte(schema.messages.sentAt, since))),
    d.select({ n: count() }).from(schema.messages).where(and(eq(schema.messages.workspaceId, workspaceId), eq(schema.messages.direction, "inbound"), gte(schema.messages.receivedAt, since))),
    d.select().from(schema.messages).where(and(eq(schema.messages.workspaceId, workspaceId), eq(schema.messages.status, "uncertain"))).limit(20),
    d.select({ id: schema.clients.id, name: schema.clients.name, status: schema.clients.status }).from(schema.clients).where(eq(schema.clients.workspaceId, workspaceId)).orderBy(desc(schema.clients.createdAt)),
  ]);
  const campaigns = clients.length
    ? await d
        .select({ id: schema.campaigns.id, name: schema.campaigns.name, status: schema.campaigns.status, clientId: schema.campaigns.clientId })
        .from(schema.campaigns)
        .where(and(eq(schema.campaigns.workspaceId, workspaceId), inArray(schema.campaigns.status, ["active", "paused", "draft", "approved"])))
        .orderBy(desc(schema.campaigns.updatedAt))
        .limit(10)
    : [];
  const byStage = Object.fromEntries(funnel.map((f) => [f.stage, f.n]));
  const clientName = Object.fromEntries(clients.map((c) => [c.id, c.name]));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        {!config.sendingEnabled() && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1 text-xs text-amber-800">Dry-run mode: SENDING_ENABLED is off, nothing is emailed.</p>}
      </div>

      {waiting[0].n > 0 && (
        <Link href="/ops/inbox" className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-900">
          <span className="text-lg font-semibold">{waiting[0].n} interested {waiting[0].n === 1 ? "lead is" : "leads are"} waiting for a reply.</span>{" "}
          Reply in minutes, not days → open the inbox
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Sent (7 days)" value={sent7[0].n} />
        <Stat label="Replies (7 days)" value={replies7[0].n} />
        <Stat label="Interested (all time)" value={(byStage.interested ?? 0) + (byStage.qualified ?? 0)} />
        <Stat label="Qualified" value={byStage.qualified ?? 0} />
      </div>

      <Card>
        <CardHeader><CardTitle>Funnel</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-6">
          {FUNNEL.map((s) => (
            <div key={s}>
              <p className="text-2xl font-semibold">{byStage[s] ?? 0}</p>
              <p className="text-xs capitalize text-muted-foreground">{s}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {uncertain.length > 0 && (
        <Card className="border-red-300">
          <CardHeader>
            <CardTitle>Sends that need a check</CardTitle>
            <CardDescription>Gmail errored mid-send. Look in the mailbox&apos;s Sent folder, then mark what happened. These are never retried automatically.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {uncertain.map((m) => (
              <form key={m.id} action={resolveUncertain} className="flex flex-wrap items-center gap-2 text-sm">
                <input type="hidden" name="messageId" value={m.id} />
                <span className="flex-1">{m.toEmail} · {m.subject} <span className="text-xs text-muted-foreground">({m.error})</span></span>
                <Button size="sm" variant="outline" name="outcome" value="sent">It was sent</Button>
                <Button size="sm" variant="outline" name="outcome" value="failed">Not sent</Button>
              </form>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Clients</CardTitle>
            <Button asChild size="sm" variant="outline"><Link href="/ops/clients">Manage</Link></Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {clients.length === 0 && <p className="text-sm text-muted-foreground">No clients yet. <Link className="underline" href="/ops/clients">Add your first one.</Link></p>}
            {clients.map((c) => (
              <Link key={c.id} href={`/ops/clients/${c.id}`} className="flex items-center justify-between text-sm hover:underline">
                {c.name} <StageBadge value={c.status} />
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Campaigns</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2">
            {campaigns.length === 0 && <p className="text-sm text-muted-foreground">No campaigns yet. Create one from a client page.</p>}
            {campaigns.map((c) => (
              <Link key={c.id} href={`/ops/campaigns/${c.id}`} className="flex items-center justify-between text-sm hover:underline">
                <span>{c.name} <span className="text-muted-foreground">· {clientName[c.clientId]}</span></span>
                <StageBadge value={c.status} />
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card>
      <CardContent className="pt-5">
        <p className="text-3xl font-semibold">{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}

function sevenDaysAgo() {
  return new Date(Date.now() - 7 * 86_400_000);
}
