import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import { requireOperator } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { config } from "@/lib/env";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Label, Hint } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { StageBadge } from "@/components/stage-badge";
import {
  updateCampaign, addStep, removeLastStep, enrollAll, generateDrafts, approveAll, launch, pause, resetDryRunAction, saveDraft, regenerateDraft, removeEnrollment,
} from "../../actions";

export const metadata: Metadata = { title: "Campaign" };

export default async function CampaignPage({ params }: PageProps<"/ops/campaigns/[id]">) {
  const { workspaceId } = await requireOperator();
  const { id } = await params;
  const d = db();
  const c = await d.query.campaigns.findFirst({ where: and(eq(schema.campaigns.id, id), eq(schema.campaigns.workspaceId, workspaceId)) });
  if (!c) notFound();

  const [client, steps, mailboxes, enrollments, prepCounts, msgCounts] = await Promise.all([
    d.query.clients.findFirst({ where: eq(schema.clients.id, c.clientId) }),
    d.select().from(schema.sequenceSteps).where(eq(schema.sequenceSteps.campaignId, c.id)).orderBy(asc(schema.sequenceSteps.stepNumber)),
    d.select().from(schema.mailboxes).where(eq(schema.mailboxes.clientId, c.clientId)),
    d
      .select({ e: schema.enrollments, p: schema.prospects, company: schema.companies.name })
      .from(schema.enrollments)
      .innerJoin(schema.prospects, eq(schema.prospects.id, schema.enrollments.prospectId))
      .leftJoin(schema.companies, eq(schema.companies.id, schema.prospects.companyId))
      .where(eq(schema.enrollments.campaignId, c.id))
      .orderBy(desc(schema.enrollments.createdAt))
      .limit(60),
    d.select({ s: schema.enrollments.prepStatus, n: count() }).from(schema.enrollments).where(eq(schema.enrollments.campaignId, c.id)).groupBy(schema.enrollments.prepStatus),
    d
      .select({ s: schema.messages.status, n: count() })
      .from(schema.messages)
      .innerJoin(schema.enrollments, eq(schema.enrollments.id, schema.messages.enrollmentId))
      .where(and(eq(schema.enrollments.campaignId, c.id), eq(schema.messages.direction, "outbound")))
      .groupBy(schema.messages.status),
  ]);
  const ids = enrollments.map((x) => x.e.id);
  const drafts = ids.length
    ? await d.select().from(schema.messages).where(and(inArray(schema.messages.enrollmentId, ids), eq(schema.messages.direction, "outbound"))).orderBy(asc(schema.messages.stepNumber))
    : [];
  const prep = Object.fromEntries(prepCounts.map((x) => [x.s, x.n]));
  const msgs = Object.fromEntries(msgCounts.map((x) => [x.s, x.n]));
  const enrolled = prepCounts.reduce((a, b) => a + b.n, 0);
  const aiReady = config.aiEnabled();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={`/ops/clients/${c.clientId}`} className="text-sm text-muted-foreground">← {client?.name}</Link>
          <h1 className="flex items-center gap-3 text-2xl font-semibold">{c.name} <StageBadge value={c.status} />{!config.sendingEnabled() && <StageBadge value="dry run" />}</h1>
        </div>
        <div className="flex gap-2">
          {(msgs.simulated ?? 0) > 0 && (
            <ActionForm action={resetDryRunAction}><input type="hidden" name="campaignId" value={c.id} /><SubmitButton variant="outline">Reset dry run</SubmitButton></ActionForm>
          )}
          {c.status === "active" ? (
            <form action={pause}><input type="hidden" name="campaignId" value={c.id} /><Button variant="outline">Pause</Button></form>
          ) : (
            <ActionForm action={launch}>
              <input type="hidden" name="campaignId" value={c.id} />
              <SubmitButton>{c.status === "paused" ? "Resume" : "Approve & launch"}</SubmitButton>
            </ActionForm>
          )}
        </div>
      </div>

      {/* Pipeline steps */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Step n={1} title="Enrolled" value={enrolled} />
        <Step n={2} title="Drafted" value={prep.drafted ?? 0} sub={prep.researching ? `${prep.researching} in progress` : prep.error ? `${prep.error} failed` : undefined} />
        <Step n={3} title="Approved" value={msgs.approved ?? 0} sub={msgs.draft ? `${msgs.draft} to review` : undefined} />
        <Step n={4} title="Sent" value={msgs.sent ?? 0} sub={msgs.simulated ? `${msgs.simulated} simulated (dry run)` : undefined} />
        <Step n={5} title="Needs check" value={msgs.uncertain ?? 0} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Prospects & drafts</CardTitle>
                <CardDescription>Review every email before launch. Edit freely: what you approve is exactly what gets sent.</CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <ActionForm action={enrollAll}><input type="hidden" name="campaignId" value={c.id} /><SubmitButton size="sm" variant="outline">Enroll all prospects</SubmitButton></ActionForm>
                <ActionForm action={generateDrafts}><input type="hidden" name="campaignId" value={c.id} /><SubmitButton size="sm" variant="secondary">{aiReady ? "Research & draft" : "Load written emails"}</SubmitButton></ActionForm>
                <ActionForm action={approveAll}><input type="hidden" name="campaignId" value={c.id} /><SubmitButton size="sm" variant="outline">Approve all drafts</SubmitButton></ActionForm>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {enrollments.length === 0 && <p className="text-sm text-muted-foreground">No prospects enrolled yet. Import prospects on the client page, then click “Enroll all prospects”.</p>}
              {enrollments.map(({ e, p, company }) => {
                const mine = drafts.filter((m) => m.enrollmentId === e.id);
                return (
                  <details key={e.id} className="rounded-lg border p-3 [&[open]>summary]:mb-3">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{[p.firstName, p.lastName].filter(Boolean).join(" ") || p.email}</span>
                      <span className="text-muted-foreground">{p.title ? `${p.title} · ` : ""}{company ?? p.email}</span>
                      <span className="ml-auto flex gap-1">
                        <StageBadge value={e.prepStatus === "drafted" ? (mine.every((m) => m.status !== "draft") ? "approved" : "draft") : e.prepStatus} />
                        {e.status !== "pending" && <StageBadge value={e.status} />}
                        {typeof p.research?.fitScore === "number" && <span className="text-xs text-muted-foreground">fit {p.research.fitScore}/10</span>}
                      </span>
                    </summary>
                    {e.prepError && <p className="mb-2 text-xs text-destructive">{e.prepError}</p>}
                    {p.research?.summary && (
                      <div className="mb-3 rounded-md bg-muted p-3 text-xs">
                        <p>{p.research.summary}</p>
                        {p.research.fitReason && <p className="mt-1 text-muted-foreground">Fit: {p.research.fitReason}</p>}
                        {!!p.research.sources?.length && (
                          <p className="mt-1">Sources: {p.research.sources.slice(0, 4).map((s, i) => <a key={i} href={s.url} target="_blank" rel="noreferrer" className="mr-2 underline">{(() => { try { return new URL(s.url).hostname; } catch { return s.url; } })()}</a>)}</p>
                        )}
                      </div>
                    )}
                    <div className="flex flex-col gap-3">
                      {mine.map((m) => (
                        <ActionForm key={m.id} action={saveDraft} className="gap-2 rounded-md border p-2">
                          <input type="hidden" name="messageId" value={m.id} />
                          <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>Step {m.stepNumber}{m.stepNumber! > 1 ? ` · ${steps.find((s) => s.stepNumber === m.stepNumber)?.delayDays ?? "?"} days later if no reply` : ""}</span>
                            <StageBadge value={m.status} />
                          </div>
                          <Input name="subject" defaultValue={m.subject ?? ""} disabled={!["draft", "approved", "failed"].includes(m.status)} />
                          <Textarea name="body" defaultValue={m.bodyText ?? ""} rows={7} disabled={!["draft", "approved", "failed"].includes(m.status)} />
                          {["draft", "approved", "failed"].includes(m.status) && (
                            <div className="flex gap-2">
                              <SubmitButton size="sm" variant="outline" name="intent" value="save">Save</SubmitButton>
                              <SubmitButton size="sm" name="intent" value="approve">Save & approve</SubmitButton>
                            </div>
                          )}
                        </ActionForm>
                      ))}
                      {e.currentStep === 0 && (
                        <div className="flex gap-2">
                          {aiReady && <form action={regenerateDraft}><input type="hidden" name="enrollmentId" value={e.id} /><Button size="sm" variant="ghost">Re-draft</Button></form>}
                          <form action={removeEnrollment}><input type="hidden" name="enrollmentId" value={e.id} /><Button size="sm" variant="ghost" className="text-destructive">Remove from campaign</Button></form>
                        </div>
                      )}
                    </div>
                  </details>
                );
              })}
              {enrolled > enrollments.length && <p className="text-xs text-muted-foreground">Showing the latest {enrollments.length} of {enrolled}.</p>}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader><CardTitle>Settings</CardTitle></CardHeader>
            <CardContent>
              <ActionForm action={updateCampaign}>
                <input type="hidden" name="campaignId" value={c.id} />
                <Label>Name<Input name="name" defaultValue={c.name} /></Label>
                <Label>Brief for the AI<Hint>Angle, audience, what to avoid, a link if any. Drafts are written from this + the client&apos;s offer.</Hint><Textarea name="brief" rows={6} defaultValue={c.brief ?? ""} /></Label>
                <Label>Send from
                  <Select name="mailboxId" defaultValue={c.mailboxId ?? ""}>
                    <option value="">First connected mailbox</option>
                    {mailboxes.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}
                  </Select>
                </Label>
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">Sequence</p>
                  {steps.map((s) => (
                    <div key={s.id} className="flex items-center gap-2 text-sm">
                      <span className="w-14">Step {s.stepNumber}</span>
                      {s.stepNumber === 1 ? <span className="text-muted-foreground">first email</span> : (
                        <><Input name={`delay_${s.stepNumber}`} type="number" min={1} max={30} defaultValue={s.delayDays} className="w-20" /><span className="text-muted-foreground">days after previous</span></>
                      )}
                    </div>
                  ))}
                </div>
                <div><SubmitButton size="sm">Save settings</SubmitButton></div>
              </ActionForm>
              <div className="mt-3 flex gap-2">
                <form action={addStep}><input type="hidden" name="campaignId" value={c.id} /><Button size="sm" variant="outline">+ Follow-up</Button></form>
                <form action={removeLastStep}><input type="hidden" name="campaignId" value={c.id} /><Button size="sm" variant="ghost">− Last step</Button></form>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>How launch works</CardTitle></CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              <ol className="list-decimal space-y-1 pl-4">
                <li>Only prospects whose step-1 email is approved start.</li>
                <li>Sends go out Mon-Fri inside the mailbox&apos;s window, at most one every 4 minutes, under its daily cap.</li>
                <li>A reply stops that prospect&apos;s follow-ups instantly and lands in the Inbox, labelled by AI.</li>
                <li>Unsubscribes and bounces are added to the do-not-contact list automatically.</li>
                <li>{config.sendingEnabled() ? "Live sending is ON." : "Dry run: SENDING_ENABLED is off, so nothing is actually emailed."}</li>
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Step({ n, title, value, sub }: { n: number; title: string; value: number; sub?: string }) {
  return (
    <Card>
      <CardContent className="pt-4">
        <p className="text-xs text-muted-foreground">{n}. {title}</p>
        <p className="text-2xl font-semibold">{value}</p>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </CardContent>
    </Card>
  );
}
