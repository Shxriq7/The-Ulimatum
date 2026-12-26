import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { requireOperator } from "@/server/auth/session";
import { monthSpendUsd } from "@/server/modules/ai-usage";
import { db, schema } from "@/server/db";
import { refusedReason } from "@/server/modules/refused";
import { listDoNotContact } from "@/server/modules/profile";
import { STEPS } from "@/lib/profile";
import { config } from "@/lib/env";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Label, Hint } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PageHeader } from "@/components/page-header";
import { StageBadge } from "@/components/stage-badge";
import { AccessLinkForm } from "./access-link-form";
import { openAccessLinks } from "@/server/modules/access-links";
import { updateClient, importProspectsAction, createCampaign, updateMailbox, createAgentKeyAction, revokeAgentKeyAction, revokeAccessLinkAction, removePortalUserAction, startAutopilotAction, pauseClientAction, resumeClientAction } from "../../actions";

export const metadata: Metadata = { title: "Client" };

const join = (a?: string[]) => (a ?? []).join("\n");

export default async function ClientPage({ params, searchParams }: PageProps<"/ops/clients/[id]">) {
  const { workspaceId } = await requireOperator();
  const { id } = await params;
  const sp = await searchParams;
  const d = db();
  const client = await d.query.clients.findFirst({ where: and(eq(schema.clients.id, id), eq(schema.clients.workspaceId, workspaceId)) });
  if (!client) notFound();

  const [mailboxes, campaigns, prospects, stageCounts, portalUsers, links] = await Promise.all([
    d.select().from(schema.mailboxes).where(eq(schema.mailboxes.clientId, id)),
    d.select().from(schema.campaigns).where(eq(schema.campaigns.clientId, id)).orderBy(desc(schema.campaigns.createdAt)),
    d.select({ p: schema.prospects, company: schema.companies.name }).from(schema.prospects).leftJoin(schema.companies, eq(schema.companies.id, schema.prospects.companyId)).where(eq(schema.prospects.clientId, id)).orderBy(desc(schema.prospects.createdAt)).limit(100),
    d.select({ stage: schema.prospects.stage, n: count() }).from(schema.prospects).where(eq(schema.prospects.clientId, id)).groupBy(schema.prospects.stage),
    d.select({ id: schema.profiles.id, email: schema.profiles.email }).from(schema.clientUsers).innerJoin(schema.profiles, eq(schema.profiles.id, schema.clientUsers.userId)).where(eq(schema.clientUsers.clientId, id)),
    openAccessLinks({ workspaceId, clientId: id }),
  ]);
  const agentKeys = await d.select().from(schema.agentKeys).where(and(eq(schema.agentKeys.clientId, id), isNull(schema.agentKeys.revokedAt)));
  const doNotContact = await listDoNotContact({ workspaceId, clientId: client.id });
  const refused = refusedReason(client.name, client.offer?.about, client.offer?.summary);
  const total = stageCounts.reduce((a, b) => a + b.n, 0);
  const aiSpent = await monthSpendUsd(client.id);
  const googleReady = (() => { try { config.google(); return true; } catch { return false; } })();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageHeader back={{ href: "/ops/clients", label: "Clients" }} title={<>{client.name} <StageBadge value={client.status} /></>} />
        <p className="mt-1 text-sm text-muted-foreground">
          {config.aiEnabled() ? `AI spend this month: $${aiSpent.toFixed(2)} of $${config.aiMonthlyCapUsd()} cap (${config.aiModel()})` : "AI is off (no Claude key): replies are sorted by rules and by you."}
        </p>
        {sp.connected && <p className="mt-2 text-sm font-semibold text-primary">Connected {String(sp.connected)}. It starts in warming mode.</p>}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-6">
          {/* Offer & ICP */}
          <Card>
            <CardHeader>
              <CardTitle>Offer & targeting</CardTitle>
              <CardDescription>The AI writes from this. Be specific: vague in, vague out.</CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={updateClient}>
                <input type="hidden" name="clientId" value={client.id} />
                <input type="hidden" name="loadedAt" value={client.updatedAt.getTime()} />
                <div className="grid gap-3 sm:grid-cols-3">
                  <Label>Name<Input name="name" defaultValue={client.name} /></Label>
                  <Label>Website<Input name="website" defaultValue={client.website ?? ""} /></Label>
                  <Label>Status
                    <Select name="status" defaultValue={client.status}>
                      {["onboarding", "active", "paused", "churned"].map((s) => <option key={s}>{s}</option>)}
                    </Select>
                  </Label>
                </div>
                <Label>About the company<Hint>What it does and where it&apos;s based.</Hint><Textarea name="about" defaultValue={client.offer?.about ?? ""} /></Label>
                <Label>What they sell<Hint>One or two sentences, in plain words.</Hint><Textarea name="offerSummary" defaultValue={client.offer?.summary ?? ""} /></Label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Label>Value props<Hint>One per line</Hint><Textarea name="valueProps" defaultValue={join(client.offer?.valueProps)} /></Label>
                  <Label>Proof points<Hint>Real clients, numbers, credentials. Never invent.</Hint><Textarea name="proofPoints" defaultValue={join(client.offer?.proofPoints)} /></Label>
                  <Label>Call to action<Input name="callToAction" defaultValue={client.offer?.callToAction ?? ""} placeholder="15-min call next week?" /></Label>
                  <Label>Tone<Input name="tone" defaultValue={client.offer?.tone ?? ""} placeholder="Direct, warm, no fluff" /></Label>
                  <Label className="sm:col-span-2">Never say<Hint>Words, claims or promises to keep out of every email. One per line.</Hint><Textarea name="avoid" defaultValue={join(client.offer?.avoid)} /></Label>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Label>Markets<Textarea name="markets" defaultValue={join(client.icp?.markets)} placeholder="UAE&#10;KSA" /></Label>
                  <Label>Industries<Textarea name="industries" defaultValue={join(client.icp?.industries)} /></Label>
                  <Label>Company sizes<Textarea name="companySizes" defaultValue={join(client.icp?.companySizes)} placeholder="10-200 staff" /></Label>
                  <Label>Decision-maker roles<Textarea name="roles" defaultValue={join(client.icp?.roles)} /></Label>
                  <Label>Exclusions<Textarea name="exclusions" defaultValue={join(client.icp?.exclusions)} placeholder="Existing customers, competitors" /></Label>
                  <Label>Qualification criteria<Textarea name="qualificationCriteria" defaultValue={join(client.icp?.qualificationCriteria)} placeholder="Budget > AED 5k/mo" /></Label>
                </div>
                <div><SubmitButton>Save</SubmitButton></div>
              </ActionForm>
              {doNotContact.length > 0 && (
                <details className="mt-4 text-sm">
                  <summary className="cursor-pointer font-medium">Client&apos;s do-not-contact list ({doNotContact.length})</summary>
                  <p className="mt-2 max-h-60 overflow-y-auto whitespace-pre-line text-xs text-muted-foreground">{doNotContact.join("\n")}</p>
                </details>
              )}
            </CardContent>
          </Card>

          {/* Prospects */}
          <Card>
            <CardHeader>
              <CardTitle>Prospects <span className="text-muted-foreground">({total})</span></CardTitle>
              <CardDescription className="flex flex-wrap gap-2">{stageCounts.map((s) => <span key={s.stage}><StageBadge value={s.stage} /> {s.n}</span>)}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <ActionForm action={importProspectsAction}>
                <input type="hidden" name="clientId" value={client.id} />
                <Label>Import CSV<Hint>Columns we understand: email, first name, last name, full name, title, company, website, linkedin, industry, city, country, notes. Ready-written emails go in subject1, body1, subject2, body2, subject3, body3 (follow-ups can leave the subject empty). Re-importing a known email attaches its emails. Duplicates and do-not-contact addresses are skipped.</Hint>
                  <Input type="file" name="file" accept=".csv,text/csv" />
                </Label>
                <Label>…or paste rows<Textarea name="csv" placeholder={"email,first name,company,website,title\nali@acme.ae,Ali,Acme,acme.ae,CEO"} className="font-mono text-xs" /></Label>
                <div><SubmitButton variant="secondary">Import</SubmitButton></div>
              </ActionForm>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[38rem] text-sm [&_td]:py-2.5 [&_td]:pr-4 [&_th]:pr-4 [&_th]:font-semibold">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Name</th><th>Email</th><th>Company</th><th>Title</th><th>Stage</th></tr></thead>
                  <tbody>
                    {prospects.map(({ p, company }) => (
                      <tr key={p.id} className="border-t">
                        <td className="font-medium">{[p.firstName, p.lastName].filter(Boolean).join(" ") || "-"}</td>
                        <td>{p.email}</td><td>{company ?? "-"}</td><td>{p.title ?? "-"}</td><td><StageBadge value={p.stage} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {total > 100 && <p className="mt-2 text-xs text-muted-foreground">Showing the latest 100.</p>}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          {/* Autopilot */}
          <Card>
            <CardHeader>
              <CardTitle>Autopilot</CardTitle>
              <CardDescription>The client&apos;s chat finds companies and writes to them. Emails that pass the automatic checks go out without your approval.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              {client.status === "paused" ? (
                <>
                  <p><span className="font-semibold">Paused.</span> {client.pausedReason ?? "Nothing is sent, follow-ups included."}</p>
                  <form action={resumeClientAction}><input type="hidden" name="clientId" value={client.id} /><Button>Resume</Button></form>
                </>
              ) : (
                <>
                  {client.autopilotAt ? (
                    <p>On since {client.autopilotAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Dubai" })}. It pauses itself if emails bounce, people keep opting out, or Gmail fails.</p>
                  ) : (
                    <ActionForm action={startAutopilotAction}>
                      <input type="hidden" name="clientId" value={client.id} />
                      {refused && <p className="rounded-lg bg-warn-soft p-3 text-warn-ink">Their details mention {refused}. If that&apos;s what they do, don&apos;t take them on.</p>}
                      <label className="flex min-h-11 items-center gap-3 font-semibold"><input type="checkbox" name="halal" value="yes" required className="size-5 shrink-0 accent-primary" />I checked: this business is halal</label>
                      <div><SubmitButton>Start autopilot</SubmitButton></div>
                    </ActionForm>
                  )}
                  <form action={pauseClientAction}><input type="hidden" name="clientId" value={client.id} /><Button variant="outline">Pause all emails</Button></form>
                </>
              )}
            </CardContent>
          </Card>

          {/* Campaigns */}
          <Card>
            <CardHeader><CardTitle>Campaigns</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-3">
              {campaigns.map((c) => (
                <Link key={c.id} href={`/ops/campaigns/${c.id}`} className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium underline-offset-4 hover:underline">{c.name}<StageBadge value={c.status} /></Link>
              ))}
              <form action={createCampaign} className="flex flex-col gap-2 border-t pt-3">
                <input type="hidden" name="clientId" value={client.id} />
                <Input name="name" placeholder="Campaign name, e.g. Dubai clinics Jan" required />
                <Textarea name="brief" placeholder="Angle for the AI: what to pitch, to whom, what to avoid, any link to include." />
                <Button type="submit" size="sm">New campaign</Button>
              </form>
            </CardContent>
          </Card>

          {/* Mailboxes */}
          <Card>
            <CardHeader>
              <CardTitle>Sending mailboxes</CardTitle>
              <CardDescription>Use a secondary domain the client owns, warmed for 2 to 3 weeks. Never their main domain.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {mailboxes.map((m) => (
                <ActionForm key={m.id} action={updateMailbox} className="rounded-lg border p-3">
                  <input type="hidden" name="mailboxId" value={m.id} />
                  <div className="flex items-center justify-between text-sm font-medium">{m.email}<StageBadge value={m.status} /></div>
                  {m.lastError && <p className="text-xs text-destructive">{m.lastError}</p>}
                  <p className="text-xs text-muted-foreground">Last reply sync: {m.lastSyncedAt ? m.lastSyncedAt.toLocaleString("en-GB", { timeZone: "Asia/Dubai" }) : "never"}</p>
                  <Label>Sender name<Input name="displayName" defaultValue={m.displayName ?? ""} placeholder="Ahmed from Friend Co" /></Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Label>Status<Select name="status" defaultValue={["warming", "active", "paused"].includes(m.status) ? m.status : "paused"}>{["warming", "active", "paused"].map((s) => <option key={s}>{s}</option>)}</Select></Label>
                    <Label>Daily cap<Input name="dailySendLimit" type="number" min={1} max={200} defaultValue={m.dailySendLimit} /></Label>
                    <Label>Window start<Input name="sendWindowStartHour" type="number" min={0} max={23} defaultValue={m.sendWindowStartHour} /></Label>
                    <Label>Window end<Input name="sendWindowEndHour" type="number" min={1} max={24} defaultValue={m.sendWindowEndHour} /></Label>
                  </div>
                  <Label>Timezone<Input name="timezone" defaultValue={m.timezone} /></Label>
                  <Label>Signature<Hint>Plain text, appended to every email.</Hint><Textarea name="signature" defaultValue={m.signatureHtml ?? ""} /></Label>
                  <div><SubmitButton size="sm" variant="secondary">Save mailbox</SubmitButton></div>
                </ActionForm>
              ))}
              {googleReady ? (
                <Button asChild variant="outline"><a href={`/api/google/oauth/start?clientId=${client.id}`}>+ Connect a Gmail / Workspace mailbox</a></Button>
              ) : (
                <p className="text-sm text-muted-foreground">Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel to connect mailboxes.</p>
              )}
              <p className="text-xs text-muted-foreground">Have the mailbox owner sign in on the Google screen. We never see the password, and they can revoke access any time.</p>
            </CardContent>
          </Card>

          {/* Chat connection */}
          <Card>
            <CardHeader>
              <CardTitle>Chat connection</CardTitle>
              <CardDescription>
                A key lets this client&apos;s Claude chat read targeting, prospects and replies, and write back research, emails and reply labels for this client only. With autopilot off, its emails wait for your approval.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              {agentKeys.map((k) => (
                <div key={k.id} className="flex items-center justify-between gap-2">
                  <span>{k.name} <span className="font-mono text-xs text-muted-foreground">{k.prefix}…</span>{k.lastUsedAt && <span className="text-xs text-muted-foreground"> · used {k.lastUsedAt.toISOString().slice(0, 16).replace("T", " ")}</span>}</span>
                  <form action={revokeAgentKeyAction}><input type="hidden" name="keyId" value={k.id} /><input type="hidden" name="clientId" value={client.id} /><Button size="sm" variant="ghost">Revoke</Button></form>
                </div>
              ))}
              <ActionForm action={createAgentKeyAction}>
                <input type="hidden" name="clientId" value={client.id} />
                <Input name="name" placeholder="e.g. Claude chat for this client" />
                <div><SubmitButton size="sm" variant="secondary">Create key</SubmitButton></div>
              </ActionForm>
              <a className="text-xs underline" href={`/ops/clients/${client.id}/export`}>Download prospects that need emails (CSV, for when the chat can&apos;t connect)</a>
            </CardContent>
          </Card>

          {/* Portal access */}
          <Card>
            <CardHeader>
              <CardTitle>Client portal access</CardTitle>
              <CardDescription>Send them a link on WhatsApp. They choose a password, fill in the guided setup, then see their campaigns and opportunities. Their answers land in Offer &amp; targeting.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              <p>
                Guided setup:{" "}
                {client.onboardingCompletedAt
                  ? `finished ${client.onboardingCompletedAt.toLocaleDateString("en-GB", { timeZone: "Asia/Dubai" })}`
                  : client.onboardingStep > 0 ? `${client.onboardingStep} of ${STEPS.length} steps done` : "not started"}
              </p>
              {portalUsers.map((u) => (
                <div key={u.id} className="flex flex-col gap-2 border-t pt-3">
                  <p className="font-medium break-words">{u.email}</p>
                  <div className="flex flex-wrap items-start gap-2">
                    <AccessLinkForm clientId={client.id} userId={u.id} clientName={client.name} label="New password link" />
                    <form action={removePortalUserAction}>
                      <input type="hidden" name="clientId" value={client.id} /><input type="hidden" name="userId" value={u.id} />
                      <Button size="sm" variant="ghost">Remove access</Button>
                    </form>
                  </div>
                </div>
              ))}
              {links.map((l) => (
                <form key={l.id} action={revokeAccessLinkAction} className="flex items-center justify-between gap-2 border-t pt-3">
                  <input type="hidden" name="linkId" value={l.id} /><input type="hidden" name="clientId" value={client.id} />
                  <span className="text-muted-foreground">{l.userId ? "Password link" : "Invite link"} not used yet, works until {l.expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Dubai" })}</span>
                  <Button size="sm" variant="ghost">Cancel link</Button>
                </form>
              ))}
              <div className="border-t pt-3"><AccessLinkForm clientId={client.id} clientName={client.name} label="Create invite link" primary /></div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
