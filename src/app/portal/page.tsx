import type { Metadata } from "next";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { requireClientUser } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StageBadge } from "@/components/stage-badge";

export const metadata: Metadata = { title: "Your opportunities" };

export default async function PortalPage() {
  const { clientId } = await requireClientUser();
  const d = db();
  const client = await d.query.clients.findFirst({ where: eq(schema.clients.id, clientId) });
  const [opps, campaigns, sent, replies] = await Promise.all([
    d
      .select({ o: schema.opportunities, p: schema.prospects, company: schema.companies.name, reply: schema.messages.bodyText, repliedAt: schema.messages.receivedAt })
      .from(schema.opportunities)
      .innerJoin(schema.prospects, eq(schema.prospects.id, schema.opportunities.prospectId))
      .leftJoin(schema.companies, eq(schema.companies.id, schema.prospects.companyId))
      .leftJoin(schema.messages, eq(schema.messages.id, schema.opportunities.sourceMessageId))
      .where(and(eq(schema.opportunities.clientId, clientId), eq(schema.opportunities.visibleToClient, true)))
      .orderBy(desc(schema.opportunities.createdAt)),
    d.select({ name: schema.campaigns.name, status: schema.campaigns.status }).from(schema.campaigns).where(and(eq(schema.campaigns.clientId, clientId), inArray(schema.campaigns.status, ["active", "paused", "completed"]))),
    d.select({ n: count() }).from(schema.messages).where(and(eq(schema.messages.clientId, clientId), eq(schema.messages.direction, "outbound"), eq(schema.messages.status, "sent"))),
    d.select({ n: count() }).from(schema.messages).where(and(eq(schema.messages.clientId, clientId), eq(schema.messages.direction, "inbound"))),
  ]);

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-6">
      <div>
        <p className="text-sm text-muted-foreground">The Ultimatum · {client?.name}</p>
        <h1 className="text-2xl font-semibold">Your opportunities</h1>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Emails sent" value={sent[0].n} />
        <Stat label="Replies" value={replies[0].n} />
        <Stat label="Interested leads" value={opps.length} />
      </div>
      {campaigns.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Campaigns</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-3 text-sm">{campaigns.map((c) => <span key={c.name}>{c.name} <StageBadge value={c.status} /></span>)}</CardContent>
        </Card>
      )}
      {opps.length === 0 && <p className="text-sm text-muted-foreground">No interested leads yet. They show up here as soon as someone says yes.</p>}
      <div className="grid gap-3">
        {opps.map(({ o, p, company, reply, repliedAt }) => (
          <Card key={o.id}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">{[p.firstName, p.lastName].filter(Boolean).join(" ") || p.email} <StageBadge value={o.stage} /></CardTitle>
              <CardDescription>{[p.title, company, p.email].filter(Boolean).join(" · ")}{repliedAt ? ` · replied ${repliedAt.toLocaleDateString("en-GB")}` : ""}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {o.qualificationNotes && <p><span className="font-medium">Why it&apos;s qualified:</span> {o.qualificationNotes}</p>}
              {reply && <p className="whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">{reply.slice(0, 800)}</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <Card><CardContent className="pt-5"><p className="text-3xl font-semibold">{value}</p><p className="text-xs text-muted-foreground">{label}</p></CardContent></Card>;
}
