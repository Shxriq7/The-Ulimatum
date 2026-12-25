import type { Metadata } from "next";
import Link from "next/link";
import { count, desc, eq } from "drizzle-orm";
import { requireOperator } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { StageBadge } from "@/components/stage-badge";
import { createClient } from "../actions";

export const metadata: Metadata = { title: "Clients" };

export default async function ClientsPage() {
  const { workspaceId } = await requireOperator();
  const rows = await db()
    .select({ id: schema.clients.id, name: schema.clients.name, website: schema.clients.website, status: schema.clients.status, prospects: count(schema.prospects.id) })
    .from(schema.clients)
    .leftJoin(schema.prospects, eq(schema.prospects.clientId, schema.clients.id))
    .where(eq(schema.clients.workspaceId, workspaceId))
    .groupBy(schema.clients.id)
    .orderBy(desc(schema.clients.createdAt));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Clients</h1>
      <Card>
        <CardHeader><CardTitle>New client</CardTitle></CardHeader>
        <CardContent>
          <form action={createClient} className="flex flex-col gap-3 sm:flex-row">
            <Input name="name" placeholder="Business name" required />
            <Input name="website" placeholder="https://their-site.com" />
            <Button type="submit">Create</Button>
          </form>
        </CardContent>
      </Card>
      <div className="grid gap-3">
        {rows.map((c) => (
          <Link key={c.id} href={`/ops/clients/${c.id}`}>
            <Card className="hover:border-foreground/30">
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>{c.name}</CardTitle>
                  <p className="text-sm text-muted-foreground">{c.website ?? "no website"} · {c.prospects} prospects</p>
                </div>
                <StageBadge value={c.status} />
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
