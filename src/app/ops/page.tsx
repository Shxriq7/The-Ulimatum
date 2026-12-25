import type { Metadata } from "next";
import { Suspense } from "react";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { requireOperator } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Ops" };

export default function OpsPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Needs a human</h1>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <OpsDashboard />
      </Suspense>
    </div>
  );
}

async function OpsDashboard() {
  const { workspaceId } = await requireOperator();
  const d = db();

  const funnel = await d
    .select({ stage: schema.prospects.stage, n: count() })
    .from(schema.prospects)
    .where(eq(schema.prospects.workspaceId, workspaceId))
    .groupBy(schema.prospects.stage);

  // Replies classified as interested/question whose opportunity is still at "interested" = waiting on us.
  const waiting = await d
    .select({
      oppId: schema.opportunities.id,
      email: schema.prospects.email,
      name: schema.prospects.firstName,
      client: schema.clients.name,
      createdAt: schema.opportunities.createdAt,
      reply: schema.messages.bodyText,
    })
    .from(schema.opportunities)
    .innerJoin(schema.prospects, eq(schema.prospects.id, schema.opportunities.prospectId))
    .innerJoin(schema.clients, eq(schema.clients.id, schema.opportunities.clientId))
    .leftJoin(schema.messages, eq(schema.messages.id, schema.opportunities.sourceMessageId))
    .where(and(eq(schema.opportunities.workspaceId, workspaceId), inArray(schema.opportunities.stage, ["interested"])))
    .orderBy(desc(schema.opportunities.createdAt))
    .limit(50);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {funnel.length === 0 && <p className="text-sm text-muted-foreground">No prospects yet.</p>}
        {funnel.map((f) => (
          <Badge key={f.stage}>{f.stage}: {f.n}</Badge>
        ))}
      </div>
      <div className="grid gap-4">
        {waiting.length === 0 && <p className="text-sm text-muted-foreground">Inbox zero. Go find more leads.</p>}
        {waiting.map((w) => (
          <Card key={w.oppId}>
            <CardHeader>
              <CardTitle>{w.name ?? w.email}</CardTitle>
              <CardDescription>{w.client} · {w.email} · {w.createdAt.toLocaleString("en-GB", { timeZone: "Asia/Dubai" })}</CardDescription>
            </CardHeader>
            <CardContent className="whitespace-pre-wrap text-sm">{w.reply?.slice(0, 600)}</CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
