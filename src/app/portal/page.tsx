import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { Check } from "lucide-react";
import { requireClientUser } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { cn } from "@/lib/utils";
import { StageBadge } from "@/components/stage-badge";
import { vapidPublicKey } from "@/server/modules/notifications";
import { InstallCard } from "./install-card";
import { NotifyCard } from "./notify-card";
import { RefreshOnReturn } from "./refresh-on-return";
import { PortalShell } from "./shell";

export const metadata: Metadata = { title: "Your opportunities" };

export default async function PortalPage() {
  const { clientId, workspaceId } = await requireClientUser();
  const d = db();
  const mine = (t: { clientId: typeof schema.messages.clientId; workspaceId: typeof schema.messages.workspaceId }) => and(eq(t.clientId, clientId), eq(t.workspaceId, workspaceId));
  const [[client], opps, campaigns, sent, replies] = await Promise.all([
    d.select({ name: schema.clients.name, completedAt: schema.clients.onboardingCompletedAt }).from(schema.clients).where(and(eq(schema.clients.id, clientId), eq(schema.clients.workspaceId, workspaceId))),
    d
      .select({ o: schema.opportunities, p: schema.prospects, company: schema.companies.name, reply: schema.messages.bodyText, repliedAt: schema.messages.receivedAt })
      .from(schema.opportunities)
      .innerJoin(schema.prospects, eq(schema.prospects.id, schema.opportunities.prospectId))
      .leftJoin(schema.companies, eq(schema.companies.id, schema.prospects.companyId))
      .leftJoin(schema.messages, eq(schema.messages.id, schema.opportunities.sourceMessageId))
      .where(and(eq(schema.opportunities.clientId, clientId), eq(schema.opportunities.workspaceId, workspaceId), eq(schema.opportunities.visibleToClient, true)))
      .orderBy(desc(schema.opportunities.createdAt)),
    d.select({ id: schema.campaigns.id, name: schema.campaigns.name, status: schema.campaigns.status }).from(schema.campaigns).where(and(eq(schema.campaigns.clientId, clientId), eq(schema.campaigns.workspaceId, workspaceId), inArray(schema.campaigns.status, ["active", "paused", "completed"]))),
    d.select({ n: count() }).from(schema.messages).where(and(mine(schema.messages), eq(schema.messages.direction, "outbound"), eq(schema.messages.status, "sent"))),
    d.select({ n: count() }).from(schema.messages).where(and(mine(schema.messages), eq(schema.messages.direction, "inbound"))),
  ]);
  // New clients go straight to setup. If we already run campaigns for them, don't lock them out of their opportunities.
  if (!client?.completedAt && campaigns.length === 0) redirect("/portal/setup");

  const sentCount = sent[0].n;
  const title = opps.length === 0 ? (sentCount ? "No yes yet. We're still asking." : "We have what we need") : opps.length === 1 ? "1 person wants to talk" : `${opps.length} people want to talk`;

  return (
    <PortalShell
      active="opportunities"
      hero={
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <p className="text-base text-white/85">{client.name}</p>
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-balance lg:text-5xl">{title}</h1>
          </div>
          {sentCount > 0 && (
            <dl className="flex gap-10">
              <Stat label="Emails sent" value={sentCount} />
              <Stat label="Replies" value={replies[0].n} />
            </dl>
          )}
        </div>
      }
    >
      <RefreshOnReturn />
      {!client.completedAt && (
        <p className="rounded-xl bg-secondary p-4 text-base">
          We filled in your details to get started. <Link href="/portal/setup" className="font-semibold text-primary underline underline-offset-4">Check they&apos;re right</Link>
        </p>
      )}

      <NotifyCard serverKey={vapidPublicKey()} dismissible />

      {opps.length > 0 && (
        <ul className="flex flex-col gap-4">
          {opps.map(({ o, p, company, reply, repliedAt }) => (
            <li key={o.id} id={`o-${o.id}`} className="scroll-mt-4 target:border-primary flex flex-col gap-4 rounded-xl border p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-xl font-bold tracking-tight break-words">{[p.firstName, p.lastName].filter(Boolean).join(" ") || p.email}</h2>
                  <p className="text-base text-muted-foreground">{[p.title, company].filter(Boolean).join(", ")}</p>
                </div>
                <StageBadge value={o.stage} className="text-sm" />
              </div>
              {reply && <blockquote className="rounded-lg bg-muted p-4 text-base break-words whitespace-pre-wrap">{reply.length > 800 ? `${reply.slice(0, 800)}…` : reply}</blockquote>}
              {o.qualificationNotes && <p className="text-base"><span className="font-semibold">Why it&apos;s a good fit:</span> {o.qualificationNotes}</p>}
              <p className="flex flex-wrap items-center gap-x-4 text-sm text-muted-foreground">
                <a href={`mailto:${p.email}`} className="inline-flex min-h-11 items-center font-semibold break-all text-primary underline-offset-4 hover:underline">{p.email}</a>
                {repliedAt && <span>Replied {repliedAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dubai" })}</span>}
              </p>
            </li>
          ))}
        </ul>
      )}

      {opps.length === 0 && (
        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-bold tracking-tight">What happens next</h2>
          <ol className="flex flex-col divide-y border-y">
            <Next done={Boolean(client.completedAt)} title="You tell us about your business">You can <Link href="/portal/profile" className="font-semibold text-primary underline underline-offset-4">change your answers</Link> any time.</Next>
            <Next done={sentCount > 0} title="We research companies and write to them">Every email goes through automatic checks before it goes out.</Next>
            <Next title="Interested replies show up here">You&apos;ll see who they are and what they said.</Next>
          </ol>
        </section>
      )}

      <InstallCard dismissible />

      {campaigns.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-xl font-bold tracking-tight">Campaigns</h2>
          <ul className="divide-y border-y">
            {campaigns.map((c) => <li key={c.id} className="flex items-center justify-between gap-3 py-3 text-base"><span className="min-w-0 break-words">{c.name}</span><StageBadge value={c.status} className="text-sm" /></li>)}
          </ul>
        </section>
      )}
    </PortalShell>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <div className="flex flex-col-reverse"><dt className="text-sm text-white/85">{label}</dt><dd className="text-3xl font-bold tabular-nums">{value.toLocaleString("en-GB")}</dd></div>;
}

function Next({ done, title, children }: { done?: boolean; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4 py-4">
      <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 border-input", done && "border-primary bg-primary text-white")}>{done && <Check className="size-4" strokeWidth={3} aria-label="Done" />}</span>
      <div><h3 className="text-base font-semibold">{title}</h3><p className="text-base text-muted-foreground">{children}</p></div>
    </li>
  );
}
