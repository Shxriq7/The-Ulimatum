"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { config } from "@/lib/env";
import { requireOperator, assertClientInWorkspace } from "@/server/auth/session";
import { db, schema } from "@/server/db";
import { importProspects } from "@/server/modules/prospects";
import { enrollProspects, enrollmentsNeedingPrep, prepEnrollment, approveAllDrafts, launchCampaign, pauseCampaign, getCampaign, resetDryRun, createCampaign as newCampaign } from "@/server/modules/campaigns";
import { startAutopilot, pauseClient, resumeClient } from "@/server/modules/autopilot";
import { queuePrep } from "@/server/jobs/dispatch";
import { sendManualReply } from "@/server/modules/replies";
import { suppress } from "@/server/modules/suppression";
import { createAccessLink, revokeAccessLink, removePortalUser, hasPortalLogin } from "@/server/modules/access-links";
import { supabaseAdmin } from "@/server/auth/admin";
import { logEvent } from "@/server/modules/events";

export type ActionState = { ok?: boolean; message?: string };
export type LinkState = ActionState & { url?: string };

const lines = (v: FormDataEntryValue | null) =>
  String(v ?? "").split(/\n|,/).map((s) => s.trim()).filter(Boolean);
/** One per line. For answers that may contain commas ("AED 5,000 a month"). */
const rows = (v: FormDataEntryValue | null) =>
  String(v ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
const str = (v: FormDataEntryValue | null) => (String(v ?? "").trim() || null);
const fail = (err: unknown): ActionState => ({ ok: false, message: err instanceof Error ? err.message : String(err) });

// ---------- Clients ----------

export async function createClient(form: FormData) {
  const { workspaceId, user } = await requireOperator();
  const name = z.string().min(1).parse(String(form.get("name") ?? "").trim());
  const [c] = await db().insert(schema.clients).values({ workspaceId, name, website: str(form.get("website")) }).returning({ id: schema.clients.id });
  await logEvent({ workspaceId, clientId: c.id, entityType: "client", entityId: c.id, type: "client.created", actor: user.id });
  redirect(`/ops/clients/${c.id}`);
}

export async function updateClient(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const id = String(form.get("clientId"));
    await assertClientInWorkspace(id, workspaceId);
    // The client edits the same answers in their portal. Never overwrite something newer than what this form loaded.
    const [now] = await db().select({ at: schema.clients.updatedAt }).from(schema.clients).where(and(eq(schema.clients.id, id), eq(schema.clients.workspaceId, workspaceId)));
    if (String(now.at.getTime()) !== String(form.get("loadedAt"))) {
      return { ok: false, message: "Not saved: the client changed their details after you opened this page. Copy your edits, reload, and apply them again." };
    }
    await db()
      .update(schema.clients)
      .set({
        name: String(form.get("name") ?? "").trim() || undefined,
        website: str(form.get("website")),
        status: (str(form.get("status")) as typeof schema.clients.$inferInsert.status) ?? undefined,
        ...(str(form.get("status")) === "paused" ? {} : { pausedReason: null }),
        offer: {
          about: str(form.get("about")) ?? undefined,
          summary: str(form.get("offerSummary")) ?? undefined,
          valueProps: rows(form.get("valueProps")),
          proofPoints: rows(form.get("proofPoints")),
          callToAction: str(form.get("callToAction")) ?? undefined,
          tone: str(form.get("tone")) ?? undefined,
          avoid: rows(form.get("avoid")),
        },
        icp: {
          markets: lines(form.get("markets")),
          industries: lines(form.get("industries")),
          companySizes: lines(form.get("companySizes")),
          roles: lines(form.get("roles")),
          exclusions: rows(form.get("exclusions")),
          qualificationCriteria: rows(form.get("qualificationCriteria")),
        },
      })
      .where(and(eq(schema.clients.id, id), eq(schema.clients.workspaceId, workspaceId)));
    revalidatePath(`/ops/clients/${id}`);
    return { ok: true, message: "Saved." };
  } catch (e) {
    return fail(e);
  }
}

export async function startAutopilotAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId, user } = await requireOperator();
    const clientId = z.uuid().parse(form.get("clientId"));
    const r = await startAutopilot({ workspaceId, clientId }, user.id, form.get("halal") === "yes");
    revalidatePath(`/ops/clients/${clientId}`);
    return { ok: true, message: `Autopilot is on for "${r.campaign}".${config.sendingEnabled() ? "" : " Dry run: nothing is emailed yet."}` };
  } catch (e) {
    return fail(e);
  }
}

export async function pauseClientAction(form: FormData) {
  const { workspaceId, user } = await requireOperator();
  const clientId = z.uuid().parse(form.get("clientId"));
  await pauseClient(workspaceId, clientId, null, user.id);
  revalidatePath(`/ops/clients/${clientId}`);
}

export async function resumeClientAction(form: FormData) {
  const { workspaceId, user } = await requireOperator();
  const clientId = z.uuid().parse(form.get("clientId"));
  await resumeClient(workspaceId, clientId, user.id);
  revalidatePath(`/ops/clients/${clientId}`);
}

export async function importProspectsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const clientId = String(form.get("clientId"));
    await assertClientInWorkspace(clientId, workspaceId);
    const file = form.get("file");
    let csv = String(form.get("csv") ?? "");
    if (file instanceof File && file.size > 0) {
      if (file.size > 5_000_000) throw new Error("File too large (max 5 MB).");
      csv = await file.text();
    }
    if (!csv.trim()) throw new Error("Choose a CSV file or paste rows.");
    const r = await importProspects(workspaceId, clientId, csv);
    revalidatePath(`/ops/clients/${clientId}`);
    return { ok: true, message: `Imported ${r.imported} of ${r.total} (${r.withEmails} with written emails). Emails attached to ${r.updated} existing prospects. Duplicates ${r.duplicates}, invalid ${r.invalid}, suppressed ${r.suppressed}, refused as haram ${r.refused}.` };
  } catch (e) {
    return fail(e);
  }
}

/** Creates a link to copy into WhatsApp. With a userId it resets that person's password instead of adding someone. */
export async function createAccessLinkAction(_: LinkState, form: FormData): Promise<LinkState> {
  try {
    const { workspaceId, user } = await requireOperator();
    config.supabaseAdminKey(); // fail here, not on the client's phone
    const clientId = String(form.get("clientId"));
    await assertClientInWorkspace(clientId, workspaceId);
    const token = await createAccessLink({ workspaceId, clientId }, user.id, str(form.get("userId")));
    revalidatePath(`/ops/clients/${clientId}`);
    return { ok: true, url: `${config.appUrl()}/join/${token}` };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeAccessLinkAction(form: FormData) {
  const { workspaceId } = await requireOperator();
  await revokeAccessLink(workspaceId, z.uuid().parse(form.get("linkId")));
  revalidatePath(`/ops/clients/${String(form.get("clientId"))}`);
}

export async function removePortalUserAction(form: FormData) {
  const { workspaceId, user } = await requireOperator();
  const clientId = z.uuid().parse(form.get("clientId"));
  await removePortalUser({ workspaceId, clientId }, z.uuid().parse(form.get("userId")), user.id, supabaseAdmin());
  revalidatePath(`/ops/clients/${clientId}`);
}

export async function inviteOperator(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId, user, role } = await requireOperator();
    if (role === "operator") throw new Error("Only owners and admins can invite teammates.");
    const email = z.email().parse(String(form.get("email") ?? "").trim().toLowerCase());
    const r = z.enum(["admin", "operator"]).parse(String(form.get("role") ?? "operator"));
    // Client logins made from a link never proved they own the email, so they must not become staff.
    if (await hasPortalLogin(email)) throw new Error("That email already has a client login. Use a different email for a teammate.");
    await db().insert(schema.invites).values({ workspaceId, email, role: r, invitedBy: user.id });
    revalidatePath("/ops/settings");
    return { ok: true, message: `Invited ${email}.` };
  } catch (e) {
    return fail(e);
  }
}

export async function addSuppression(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const value = String(form.get("value") ?? "").trim().toLowerCase();
    if (!value) throw new Error("Enter an email or domain.");
    await suppress({ workspaceId, email: value.includes("@") ? value : null, domain: value.includes("@") ? null : value, reason: "manual" });
    revalidatePath("/ops/settings");
    return { ok: true, message: `${value} will never be contacted.` };
  } catch (e) {
    return fail(e);
  }
}

// ---------- Mailboxes ----------

export async function updateMailbox(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const id = String(form.get("mailboxId"));
    const num = (k: string, min: number, max: number) => {
      const n = Number(form.get(k));
      if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${k} must be between ${min} and ${max}`);
      return n;
    };
    await db()
      .update(schema.mailboxes)
      .set({
        displayName: str(form.get("displayName")),
        status: z.enum(["warming", "active", "paused"]).parse(String(form.get("status"))),
        dailySendLimit: num("dailySendLimit", 1, 200),
        sendWindowStartHour: num("sendWindowStartHour", 0, 23),
        sendWindowEndHour: num("sendWindowEndHour", 1, 24),
        timezone: String(form.get("timezone") ?? "Asia/Dubai"),
        signatureHtml: str(form.get("signature")),
      })
      .where(and(eq(schema.mailboxes.id, id), eq(schema.mailboxes.workspaceId, workspaceId)));
    revalidatePath("/ops", "layout");
    return { ok: true, message: "Mailbox saved." };
  } catch (e) {
    return fail(e);
  }
}

// ---------- Campaigns ----------

export async function createCampaign(form: FormData) {
  const { workspaceId } = await requireOperator();
  const clientId = String(form.get("clientId"));
  await assertClientInWorkspace(clientId, workspaceId);
  const name = String(form.get("name") ?? "").trim() || "New campaign";
  const c = await newCampaign(workspaceId, clientId, name, str(form.get("brief")));
  redirect(`/ops/campaigns/${c.id}`);
}

export async function updateCampaign(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const c = await getCampaign(workspaceId, String(form.get("campaignId")));
    const mailboxId = str(form.get("mailboxId"));
    await db().update(schema.campaigns).set({ name: String(form.get("name") ?? c.name), brief: str(form.get("brief")), mailboxId }).where(eq(schema.campaigns.id, c.id));
    // Steps: delays (step 1 is always day 0)
    const steps = await db().select().from(schema.sequenceSteps).where(eq(schema.sequenceSteps.campaignId, c.id));
    for (const s of steps) {
      const v = form.get(`delay_${s.stepNumber}`);
      if (v !== null) await db().update(schema.sequenceSteps).set({ delayDays: s.stepNumber === 1 ? 0 : Math.max(1, Number(v) || 1) }).where(eq(schema.sequenceSteps.id, s.id));
    }
    revalidatePath(`/ops/campaigns/${c.id}`);
    return { ok: true, message: "Campaign saved." };
  } catch (e) {
    return fail(e);
  }
}

export async function addStep(form: FormData) {
  const { workspaceId } = await requireOperator();
  const c = await getCampaign(workspaceId, String(form.get("campaignId")));
  const steps = await db().select({ n: schema.sequenceSteps.stepNumber }).from(schema.sequenceSteps).where(eq(schema.sequenceSteps.campaignId, c.id));
  const next = Math.max(0, ...steps.map((s) => s.n)) + 1;
  if (next > 6) return;
  await db().insert(schema.sequenceSteps).values({ workspaceId, campaignId: c.id, stepNumber: next, delayDays: 4 });
  revalidatePath(`/ops/campaigns/${c.id}`);
}

export async function removeLastStep(form: FormData) {
  const { workspaceId } = await requireOperator();
  const c = await getCampaign(workspaceId, String(form.get("campaignId")));
  if (c.status === "active") return;
  const steps = await db().select().from(schema.sequenceSteps).where(eq(schema.sequenceSteps.campaignId, c.id));
  const last = steps.sort((a, b) => b.stepNumber - a.stepNumber)[0];
  if (last && last.stepNumber > 1) await db().delete(schema.sequenceSteps).where(eq(schema.sequenceSteps.id, last.id));
  revalidatePath(`/ops/campaigns/${c.id}`);
}

export async function enrollAll(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const id = String(form.get("campaignId"));
    const n = await enrollProspects(workspaceId, id);
    revalidatePath(`/ops/campaigns/${id}`);
    return { ok: true, message: n ? `Enrolled ${n} prospects.` : "No new eligible prospects. Import some on the client page." };
  } catch (e) {
    return fail(e);
  }
}

export async function generateDrafts(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const c = await getCampaign(workspaceId, String(form.get("campaignId")));
    const todo = await enrollmentsNeedingPrep(c.id);
    if (!todo.length) return { ok: true, message: "Every enrolled prospect already has drafts." };
    if (!config.aiEnabled()) {
      // No AI: just copy the imported emails into drafts. Pure DB work, so do it all now.
      let done = 0;
      for (const t of todo) {
        if (await prepEnrollment(t.id).catch(() => false)) done++; // reason saved on the enrollment
      }
      revalidatePath(`/ops/campaigns/${c.id}`);
      const missing = todo.length - done;
      return {
        ok: missing === 0,
        message: `Loaded written emails for ${done} prospects.${missing ? ` ${missing} have no emails yet: re-import them on the client page with subject1/body1… columns.` : " Review them below, then approve."}`,
      };
    }
    const r = await queuePrep(todo.map((t) => t.id));
    revalidatePath(`/ops/campaigns/${c.id}`);
    return {
      ok: true,
      message:
        r.mode === "queued"
          ? `Researching and drafting ${r.count} prospects in the background. Refresh in a minute or two.`
          : `Background jobs aren't connected yet, so I'm drafting the first ${r.count} now. Refresh in about a minute, then click again for more.`,
    };
  } catch (e) {
    return fail(e);
  }
}

export async function regenerateDraft(form: FormData) {
  const { workspaceId } = await requireOperator();
  const enrollmentId = String(form.get("enrollmentId"));
  const e = await db().query.enrollments.findFirst({ where: and(eq(schema.enrollments.id, enrollmentId), eq(schema.enrollments.workspaceId, workspaceId)) });
  if (!e) return;
  await db().update(schema.enrollments).set({ prepStatus: "pending" }).where(eq(schema.enrollments.id, e.id));
  await queuePrep([e.id]);
  revalidatePath(`/ops/campaigns/${e.campaignId}`);
}

export async function saveDraft(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const id = String(form.get("messageId"));
    const approve = form.get("intent") === "approve";
    const [m] = await db()
      .update(schema.messages)
      .set({ subject: String(form.get("subject") ?? ""), bodyText: String(form.get("body") ?? ""), ...(approve ? { status: "approved" as const } : {}) })
      .where(and(eq(schema.messages.id, id), eq(schema.messages.workspaceId, workspaceId), inArray(schema.messages.status, ["draft", "approved", "failed"])))
      .returning({ id: schema.messages.id });
    if (!m) throw new Error("This email was already sent or is locked.");
    return { ok: true, message: approve ? "Approved." : "Saved." };
  } catch (e) {
    return fail(e);
  }
}

export async function removeEnrollment(form: FormData) {
  const { workspaceId } = await requireOperator();
  const id = String(form.get("enrollmentId"));
  const e = await db().query.enrollments.findFirst({ where: and(eq(schema.enrollments.id, id), eq(schema.enrollments.workspaceId, workspaceId)) });
  if (!e || e.currentStep > 0) return;
  await db().delete(schema.messages).where(and(eq(schema.messages.enrollmentId, e.id), inArray(schema.messages.status, ["draft", "approved"])));
  await db().delete(schema.enrollments).where(eq(schema.enrollments.id, e.id));
  revalidatePath(`/ops/campaigns/${e.campaignId}`);
}

export async function approveAll(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const id = String(form.get("campaignId"));
    const n = await approveAllDrafts(workspaceId, id);
    revalidatePath(`/ops/campaigns/${id}`);
    return { ok: true, message: `Approved ${n} drafts.` };
  } catch (e) {
    return fail(e);
  }
}

export async function launch(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId, user } = await requireOperator();
    const id = String(form.get("campaignId"));
    const n = await launchCampaign(workspaceId, id, user.id);
    revalidatePath(`/ops/campaigns/${id}`);
    return {
      ok: true,
      message: config.sendingEnabled()
        ? `Campaign live. ${n} prospects queued. Sends go out inside the mailbox's window and under its daily cap.`
        : `Dry run started for ${n} prospects. Nothing is emailed: each step is marked "simulated" on schedule. Reset the dry run before going live.`,
    };
  } catch (e) {
    return fail(e);
  }
}

export async function resetDryRunAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId } = await requireOperator();
    const id = String(form.get("campaignId"));
    const r = await resetDryRun(workspaceId, id);
    revalidatePath(`/ops/campaigns/${id}`);
    return { ok: true, message: `Reset ${r.emails} simulated emails for ${r.prospects} prospects. The campaign is paused: launch again to start from step 1.` };
  } catch (e) {
    return fail(e);
  }
}

export async function pause(form: FormData) {
  const { workspaceId } = await requireOperator();
  const id = String(form.get("campaignId"));
  await pauseCampaign(workspaceId, id);
  revalidatePath(`/ops/campaigns/${id}`);
}

// ---------- Inbox ----------

export async function replyToProspect(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId, user } = await requireOperator();
    const body = String(form.get("body") ?? "").trim();
    if (!body) throw new Error("Write a reply first.");
    await sendManualReply(workspaceId, String(form.get("messageId")), body, user.id);
    revalidatePath("/ops/inbox");
    return { ok: true, message: "Sent." };
  } catch (e) {
    return fail(e);
  }
}

export async function setOpportunityStage(form: FormData) {
  const { workspaceId, user } = await requireOperator();
  const id = String(form.get("opportunityId"));
  const stage = z.enum(["interested", "qualified", "meeting_booked", "proposal", "won", "lost"]).parse(String(form.get("stage")));
  const notes = str(form.get("notes"));
  const [o] = await db()
    .update(schema.opportunities)
    .set({ stage, ...(notes !== null ? { qualificationNotes: notes } : {}), ownerUserId: user.id })
    .where(and(eq(schema.opportunities.id, id), eq(schema.opportunities.workspaceId, workspaceId)))
    .returning();
  if (o && stage === "qualified") await db().update(schema.prospects).set({ stage: "qualified" }).where(eq(schema.prospects.id, o.prospectId));
  revalidatePath("/ops/inbox");
}

export async function overrideLabel(form: FormData) {
  const { workspaceId, user } = await requireOperator();
  const messageId = String(form.get("messageId"));
  const label = z
    .enum(["interested", "question", "not_now", "not_interested", "unsubscribe", "out_of_office", "bounce", "wrong_person", "other"])
    .parse(String(form.get("label")));
  const m = await db().query.messages.findFirst({ where: and(eq(schema.messages.id, messageId), eq(schema.messages.workspaceId, workspaceId)) });
  if (!m) return;
  const { applyClassification } = await import("@/server/modules/replies");
  await applyClassification(messageId, { label, confidence: 1, reasoning: "Set by operator", referral: null, returnDate: null, suggestedReply: null, model: `human:${user.id}` });
  revalidatePath("/ops/inbox");
}

export async function resolveUncertain(form: FormData) {
  const { workspaceId } = await requireOperator();
  const id = String(form.get("messageId"));
  const outcome = z.enum(["sent", "failed"]).parse(String(form.get("outcome")));
  const [m] = await db()
    .update(schema.messages)
    .set({ status: outcome, ...(outcome === "sent" ? { sentAt: new Date() } : {}) })
    .where(and(eq(schema.messages.id, id), eq(schema.messages.workspaceId, workspaceId), eq(schema.messages.status, "uncertain")))
    .returning();
  // Confirmed delivered in Gmail's Sent folder: move the sequence on as if the send succeeded.
  if (m && outcome === "sent" && m.enrollmentId && m.stepNumber) {
    const e = await db().query.enrollments.findFirst({ where: eq(schema.enrollments.id, m.enrollmentId) });
    if (e) {
      const next = await db().query.sequenceSteps.findFirst({
        where: and(eq(schema.sequenceSteps.campaignId, e.campaignId), eq(schema.sequenceSteps.stepNumber, m.stepNumber + 1)),
      });
      await db()
        .update(schema.enrollments)
        .set({
          currentStep: m.stepNumber,
          nextSendAt: next ? new Date(Date.now() + next.delayDays * 86_400_000) : null,
          status: next ? "active" : "completed",
        })
        .where(eq(schema.enrollments.id, e.id));
    }
  }
  revalidatePath("/ops");
}

export async function createAgentKeyAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const { workspaceId, user } = await requireOperator();
    const clientId = String(form.get("clientId"));
    await assertClientInWorkspace(clientId, workspaceId);
    const name = str(form.get("name")) ?? "Claude chat";
    const { createAgentKey } = await import("@/server/modules/agent");
    const token = await createAgentKey(workspaceId, clientId, name, user.id);
    revalidatePath(`/ops/clients/${clientId}`);
    return { ok: true, message: `Copy this key now, it is shown only once: ${token}` };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeAgentKeyAction(form: FormData) {
  const { workspaceId } = await requireOperator();
  const { revokeAgentKey } = await import("@/server/modules/agent");
  await revokeAgentKey(workspaceId, String(form.get("keyId")));
  revalidatePath(`/ops/clients/${String(form.get("clientId"))}`);
}
