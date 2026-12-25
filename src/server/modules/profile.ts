import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { PROFILE_FIELDS, STEPS, missingAnswers, type FieldErrors, type FieldName, type Profile } from "@/lib/profile";
import { logEvent } from "./events";

/** Always comes from the session (requireClientUser) or an agent key, never from user input. */
export type ClientScope = { workspaceId: string; clientId: string };

const OFFER: FieldName[] = ["about", "summary", "valueProps", "proofPoints", "callToAction", "tone", "avoid"];
const ICP: FieldName[] = ["markets", "industries", "companySizes", "roles", "exclusions", "qualificationCriteria"];

const owned = (s: ClientScope) => and(eq(schema.clients.id, s.clientId), eq(schema.clients.workspaceId, s.workspaceId));

/** The part of the suppression list the client manages. Unsubscribes and bounces are not theirs to see or undo. */
const clientManaged = (s: ClientScope) =>
  and(eq(schema.suppressions.workspaceId, s.workspaceId), eq(schema.suppressions.clientId, s.clientId), eq(schema.suppressions.reason, "existing_customer"));

export async function listDoNotContact(s: ClientScope): Promise<string[]> {
  const rows = await db()
    .select({ email: schema.suppressions.email, domain: schema.suppressions.domain })
    .from(schema.suppressions)
    .where(clientManaged(s))
    .orderBy(asc(schema.suppressions.createdAt), asc(schema.suppressions.id));
  return rows.map((r) => r.email ?? r.domain).filter((v): v is string => Boolean(v));
}

export async function getProfile(s: ClientScope) {
  const [[c], doNotContact] = await Promise.all([db().select().from(schema.clients).where(owned(s)).limit(1), listDoNotContact(s)]);
  if (!c) throw new Error("Client not found");
  const { offer, icp } = c;
  const profile: Profile = {
    name: c.name,
    website: c.website ?? "",
    about: offer?.about ?? "",
    summary: offer?.summary ?? "",
    valueProps: offer?.valueProps ?? [],
    callToAction: offer?.callToAction ?? "",
    markets: icp?.markets ?? [],
    industries: icp?.industries ?? [],
    companySizes: icp?.companySizes ?? [],
    roles: icp?.roles ?? [],
    qualificationCriteria: icp?.qualificationCriteria ?? [],
    proofPoints: offer?.proofPoints ?? [],
    tone: offer?.tone ?? "",
    avoid: offer?.avoid ?? [],
    exclusions: icp?.exclusions ?? [],
    doNotContact,
  };
  return { profile, step: Math.min(c.onboardingStep, STEPS.length), completedAt: c.onboardingCompletedAt };
}

/**
 * Save some answers. Each field stands alone: valid ones are stored, invalid ones come back as errors,
 * so a half-typed website never costs the client the paragraph above it.
 */
export async function saveProfile(s: ClientScope, patch: unknown, step?: number): Promise<FieldErrors> {
  const input = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
  const errors: FieldErrors = {};
  const ok: Record<string, unknown> = {};
  for (const f of Object.keys(PROFILE_FIELDS) as FieldName[]) {
    if (!Object.hasOwn(input, f)) continue;
    const r = PROFILE_FIELDS[f].safeParse(input[f]);
    if (r.success) ok[f] = r.data;
    else errors[f] = r.error.issues[0]?.message ?? "Check this answer.";
  }

  const pick = (keys: FieldName[]) => Object.fromEntries(keys.filter((k) => k in ok).map((k) => [k, ok[k]]));
  const merge = (col: typeof schema.clients.offer | typeof schema.clients.icp, keys: FieldName[]) => {
    const part = pick(keys);
    return Object.keys(part).length ? sql`coalesce(${col}, '{}'::jsonb) || ${JSON.stringify(part)}::jsonb` : undefined;
  };

  await db().transaction(async (tx) => {
    const [row] = await tx
      .update(schema.clients)
      .set({
        updatedAt: new Date(),
        name: ok.name as string | undefined,
        website: "website" in ok ? (ok.website as string) || null : undefined,
        offer: merge(schema.clients.offer, OFFER),
        icp: merge(schema.clients.icp, ICP),
        // Only ever moves forward, so going back to fix something doesn't lose your place.
        onboardingStep:
          step === undefined || Object.keys(errors).length ? undefined : sql`greatest(${schema.clients.onboardingStep}, ${Math.max(0, Math.min(Math.trunc(step) || 0, STEPS.length))}::int)`,
      })
      .where(owned(s))
      .returning({ id: schema.clients.id }); // also locks the row, so two saves can't interleave below
    if (!row) throw new Error("Client not found");

    if ("doNotContact" in ok) {
      const wanted = new Set(ok.doNotContact as string[]);
      const current = await tx.select().from(schema.suppressions).where(clientManaged(s));
      const gone = current.filter((r) => !wanted.has(r.email ?? r.domain ?? "")).map((r) => r.id);
      const have = new Set(current.map((r) => r.email ?? r.domain));
      const added = [...wanted].filter((v) => !have.has(v));
      if (gone.length) await tx.delete(schema.suppressions).where(and(clientManaged(s), inArray(schema.suppressions.id, gone)));
      if (added.length)
        await tx.insert(schema.suppressions).values(
          added.map((v) => ({
            workspaceId: s.workspaceId,
            clientId: s.clientId,
            email: v.includes("@") ? v : null,
            domain: v.includes("@") ? null : v,
            reason: "existing_customer" as const,
            note: "Added by the client",
          })),
        );
    }
  });
  return errors;
}

/** Finish the guided setup. Returns what's still missing, or an empty object when done. */
export async function completeOnboarding(s: ClientScope, actor: string): Promise<FieldErrors> {
  const { profile, completedAt } = await getProfile(s);
  const missing = missingAnswers(profile);
  if (Object.keys(missing).length || completedAt) return missing;
  await db().update(schema.clients).set({ onboardingCompletedAt: new Date(), onboardingStep: STEPS.length }).where(owned(s));
  await logEvent({ ...s, entityType: "client", entityId: s.clientId, type: "client.onboarding_completed", actor });
  return {};
}
