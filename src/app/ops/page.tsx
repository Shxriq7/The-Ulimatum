import type { Metadata } from "next";
import Link from "next/link";
import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import { requireOperator } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { config } from "@/lib/env";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader, Stat, StatStrip } from "@/components/page-header";
import { StageBadge } from "@/components/stage-badge";
import { resolveUncertain } from "./actions";

export const metadata: Metadata = { title: "Overview" };

const FUNNEL = [
  { stage: "prospect", label: "Not contacted yet" },
  { stage: "contacted", label: "Contacted" },
  { stage: "respondent", label: "Replied" },
  { stage: "interested", label: "Interested" },
  { stage: "qualified", label: "Qualified" },
] as const;

export default async function OpsDashboard() {
  const { workspaceId } = await requireOperator();
  const d = db();
  const since = sevenDaysAgo();

  const [funnel, waiting, newest, sent7, replies7, uncertain, clients] = await Promise.all([
    d.select({ stage: schema.prospects.stage, n: count() }).from(schema.prospects).where(eq(schema.prospects.workspaceId, workspaceId)).groupBy(schema.prospects.stage),
    d.select({ n: count() }).from(schema.opportunities).where(and(eq(schema.opportunities.workspaceId, workspaceId), eq(schema.opportunities.stage, "interested"))),
    d
      .select({ id: schema.opportunities.id, p: schema.prospects, company: schema.companies.name, client: schema.clients.name, reply: schema.messages.bodyText })
      .from(schema.opportunities)
      .innerJoin(schema.prospects, eq(schema.prospects.id, schema.opportunities.prospectId))
      .innerJoin(schema.clients, eq(schema.clients.id, schema.opportunities.clientId))
      .leftJoin(schema.companies, eq(schema.companies.id, schema.prospects.companyId))
      .leftJoin(schema.messages, eq(schema.messages.id, schema.opportunities.sourceMessageId))
      .where(and(eq(schema.opportunities.workspaceId, workspaceId), eq(schema.opportunities.stage, "interested")))
      .orderBy(desc(schema.opportunities.createdAt))
      .limit(5),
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
  const biggest = Math.max(1, ...FUNNEL.map((f) => byStage[f.stage] ?? 0));
  const clientName = Object.fromEntries(clients.map((c) => [c.id, c.name]));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Overview" />
      {!config.sendingEnabled() && (
        <p className="rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn-ink"><span className="font-semibold">Dry run.</span> Nothing is being emailed. To go live, set SENDING_ENABLED to true in Vercel.</p>
      )}

      <section className="flex flex-col gap-5 rounded-xl bg-primary p-5 text-white sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-2xl font-extrabold leading-tight sm:text-3xl">
            {waiting[0].n === 0 ? "No one is waiting for you" : waiting[0].n === 1 ? "1 person is waiting for you" : `${waiting[0].n} people are waiting for you`}
          </h2>
          {waiting[0].n > 0 && <Button asChild className="bg-white text-deep hover:bg-secondary focus-visible:ring-white focus-visible:ring-offset-primary"><Link href="/ops/inbox">Open the inbox</Link></Button>}
        </div>
        {newest.length === 0 ? (
          <p className="max-w-xl text-white/85">When someone replies with interest or a question, they show up here first.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-white/20 border-t border-white/20">
            {newest.map((o) => (
              <li key={o.id}>
                <Link href="/ops/inbox" className="flex gap-3 py-3.5 outline-none hover:underline hover:underline-offset-4 focus-visible:ring-2 focus-visible:ring-white">
                  <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-yes" />
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold">{[[o.p.firstName, o.p.lastName].filter(Boolean).join(" ") || o.p.email, o.company].filter(Boolean).join(", ")}</span>
                    {o.reply && <span className="truncate text-white/85">{o.reply}</span>}
                    <span className="text-sm text-white/75">For {o.client}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <StatStrip className="grid-cols-2 sm:grid-cols-4">
        <Stat label="Sent, last 7 days" value={sent7[0].n} />
        <Stat label="Replies, last 7 days" value={replies7[0].n} />
        <Stat label="Interested, all time" value={(byStage.interested ?? 0) + (byStage.qualified ?? 0)} />
        <Stat label="Qualified, all time" value={byStage.qualified ?? 0} />
      </StatStrip>

      <Card>
        <CardHeader><CardTitle>Where everyone is now</CardTitle></CardHeader>
        <CardContent>
          <dl className="flex flex-col gap-3">
            {FUNNEL.map(({ stage, label }) => (
              <div key={stage} className="grid grid-cols-[8.5rem_minmax(0,1fr)_3rem] items-center gap-3 text-sm">
                <dt className="text-muted-foreground">{label}</dt>
                <dd aria-hidden className="h-3 overflow-hidden rounded-full bg-muted">
                  <span className={cn("block h-full rounded-full", stage === "interested" || stage === "qualified" ? "bg-yes" : "bg-primary")} style={{ width: `${((byStage[stage] ?? 0) / biggest) * 100}%` }} />
                </dd>
                <dd className="text-right font-semibold tabular-nums">{byStage[stage] ?? 0}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {uncertain.length > 0 && (
        <Card className="border-destructive">
          <CardHeader>
            <CardTitle>Sends that need a check</CardTitle>
            <CardDescription>Gmail errored mid-send. Look in the mailbox&apos;s Sent folder, then mark what happened. These are never retried automatically.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {uncertain.map((m) => (
              <form key={m.id} action={resolveUncertain} className="flex flex-wrap items-center gap-2 text-sm">
                <input type="hidden" name="messageId" value={m.id} />
                <span className="flex-1">{m.toEmail} · {m.subject} {m.error && <span className="text-xs text-muted-foreground">({m.error})</span>}</span>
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
          <CardContent className="flex flex-col divide-y">
            {clients.length === 0 && <p className="text-sm text-muted-foreground">No clients yet. <Link className="underline" href="/ops/clients">Add your first one.</Link></p>}
            {clients.map((c) => (
              <Link key={c.id} href={`/ops/clients/${c.id}`} className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium underline-offset-4 hover:underline">
                {c.name} <StageBadge value={c.status} />
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Campaigns</CardTitle></CardHeader>
          <CardContent className="flex flex-col divide-y">
            {campaigns.length === 0 && <p className="text-sm text-muted-foreground">No campaigns yet. Create one from a client page.</p>}
            {campaigns.map((c) => (
              <Link key={c.id} href={`/ops/campaigns/${c.id}`} className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium underline-offset-4 hover:underline">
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

function sevenDaysAgo() {
  return new Date(Date.now() - 7 * 86_400_000);
}
