import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq, and, isNull } from "drizzle-orm";
import { requireOperator } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { PageHeader } from "@/components/page-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { inviteOperator, addSuppression } from "../actions";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { workspaceId, role } = await requireOperator();
  const d = db();
  const [team, invites, suppressions] = await Promise.all([
    d.select({ email: schema.profiles.email, role: schema.workspaceMembers.role }).from(schema.workspaceMembers).innerJoin(schema.profiles, eq(schema.profiles.id, schema.workspaceMembers.userId)).where(eq(schema.workspaceMembers.workspaceId, workspaceId)),
    d.select().from(schema.invites).where(and(eq(schema.invites.workspaceId, workspaceId), isNull(schema.invites.clientId), isNull(schema.invites.acceptedAt))),
    d.select().from(schema.suppressions).where(eq(schema.suppressions.workspaceId, workspaceId)).orderBy(desc(schema.suppressions.createdAt)).limit(50),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings" />
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Team</CardTitle><CardDescription>Agency staff with access to the console. You are {role}.</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {team.map((t) => <p key={t.email}>{t.email} <span className="text-muted-foreground">· {t.role}</span></p>)}
            {invites.map((i) => <p key={i.id} className="text-muted-foreground">Invited: {i.email} · {i.role}</p>)}
            {role !== "operator" && (
              <ActionForm action={inviteOperator} className="mt-2 border-t pt-3">
                <div className="flex gap-2">
                  <Input name="email" type="email" placeholder="teammate@email.com" required />
                  <Select name="role" className="w-32"><option>operator</option><option>admin</option></Select>
                </div>
                <div><SubmitButton size="sm" variant="secondary">Invite</SubmitButton></div>
              </ActionForm>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Do-not-contact list</CardTitle><CardDescription>Checked before every send, across all clients. Unsubscribes and bounces are added automatically.</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <ActionForm action={addSuppression}>
              <div className="flex gap-2"><Input name="value" placeholder="email@x.com or domain.com" required /><SubmitButton size="sm" variant="secondary">Add</SubmitButton></div>
            </ActionForm>
            <div className="max-h-72 overflow-y-auto">
              {suppressions.map((s) => <p key={s.id} className="border-t py-2 break-words">{s.email ?? s.domain} <span className="text-muted-foreground">· {s.reason}</span></p>)}
            </div>
          </CardContent>
        </Card>
      </div>
      <p className="text-sm text-muted-foreground">Service connections: <Link href="/setup" className="font-semibold text-primary underline underline-offset-4">system status</Link>.</p>
    </div>
  );
}
