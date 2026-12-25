import type { Metadata } from "next";
import { Suspense } from "react";
import { and, desc, eq } from "drizzle-orm";
import { requireClientUser } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const metadata: Metadata = { title: "Your opportunities" };

export default function PortalPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-6">
      <h1 className="text-2xl font-semibold">Your opportunities</h1>
      <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
        <Opportunities />
      </Suspense>
    </main>
  );
}

async function Opportunities() {
  const { clientId } = await requireClientUser();
  const rows = await db()
    .select({
      id: schema.opportunities.id,
      stage: schema.opportunities.stage,
      notes: schema.opportunities.qualificationNotes,
      email: schema.prospects.email,
      firstName: schema.prospects.firstName,
      title: schema.prospects.title,
    })
    .from(schema.opportunities)
    .innerJoin(schema.prospects, eq(schema.prospects.id, schema.opportunities.prospectId))
    .where(and(eq(schema.opportunities.clientId, clientId), eq(schema.opportunities.visibleToClient, true)))
    .orderBy(desc(schema.opportunities.createdAt));

  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing yet. We&apos;ll surface interested leads here.</p>;
  return (
    <div className="grid gap-3">
      {rows.map((r) => (
        <Card key={r.id}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">{r.firstName ?? r.email} <Badge>{r.stage}</Badge></CardTitle>
            <CardDescription>{r.title} · {r.email}{r.notes ? ` · ${r.notes}` : ""}</CardDescription>
          </CardHeader>
        </Card>
      ))}
    </div>
  );
}
