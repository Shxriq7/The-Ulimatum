import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { parseCsv, domainFrom, EMAIL_RE, preparedEmailsFrom } from "./csv";
import { isSuppressed } from "./suppression";
import { refusedReason } from "./refused";
import { logEvent } from "./events";

export type ImportResult = { imported: number; duplicates: number; invalid: number; suppressed: number; total: number; withEmails: number; updated: number; refused: number };

/** Import a CSV of prospects for one client. Dedupes by email per client, skips suppressed, invalid and refused (haram) rows. */
export async function importProspects(workspaceId: string, clientId: string, csv: string, source = "csv"): Promise<ImportResult> {
  const rows = parseCsv(csv);
  const d = db();
  const result: ImportResult = { imported: 0, duplicates: 0, invalid: 0, suppressed: 0, total: rows.length, withEmails: 0, updated: 0, refused: 0 };
  const inDb = new Set<string>();
  const seen = new Set<string>();

  const emails = rows.map((r) => r.email?.toLowerCase()).filter(Boolean) as string[];
  const existing = emails.length
    ? await d
        .select({ email: schema.prospects.email })
        .from(schema.prospects)
        .where(and(eq(schema.prospects.clientId, clientId), inArray(schema.prospects.email, emails)))
    : [];
  existing.forEach((e) => { seen.add(e.email); inDb.add(e.email); });

  for (const r of rows) {
    const email = r.email?.toLowerCase();
    if (!email || !EMAIL_RE.test(email)) { result.invalid++; continue; }
    const prepared = preparedEmailsFrom(r);
    if (seen.has(email)) {
      // Re-importing a known prospect with written emails attaches them (so you can import contacts first, emails later).
      if (inDb.has(email) && prepared.length) {
        await d
          .update(schema.prospects)
          .set({ research: sql`coalesce(${schema.prospects.research}, '{}'::jsonb) || ${JSON.stringify({ preparedEmails: prepared })}::jsonb` })
          .where(and(eq(schema.prospects.clientId, clientId), eq(schema.prospects.email, email)));
        inDb.delete(email);
        result.updated++;
      } else result.duplicates++;
      continue;
    }
    seen.add(email);
    if (await isSuppressed(workspaceId, clientId, email)) { result.suppressed++; continue; }
    if (refusedReason(r.company, r.industry)) { result.refused++; continue; }

    let firstName = r.firstName || null;
    let lastName = r.lastName || null;
    if (!firstName && r.fullName) {
      const [f, ...rest] = r.fullName.split(/\s+/);
      firstName = f;
      lastName = rest.join(" ") || null;
    }

    const domain = domainFrom(r.website, email);
    let companyId: string | null = null;
    if (r.company || domain) {
      const [company] = await d
        .insert(schema.companies)
        .values({
          workspaceId, clientId,
          name: r.company || domain!,
          domain,
          industry: r.industry || null,
          city: r.city || null,
          country: r.country || null,
          sizeRange: r.sizeRange || null,
        })
        .onConflictDoUpdate({ target: [schema.companies.clientId, schema.companies.domain], set: { updatedAt: new Date() } })
        .returning({ id: schema.companies.id });
      companyId = company.id;
    }

    await d.insert(schema.prospects).values({
      workspaceId, clientId, companyId, email, firstName, lastName,
      title: r.title || null,
      linkedinUrl: r.linkedinUrl || null,
      source,
      research: r.notes || prepared.length ? { ...(r.notes ? { summary: r.notes } : {}), ...(prepared.length ? { preparedEmails: prepared } : {}) } : null,
    }).onConflictDoNothing();
    result.imported++;
    if (prepared.length) result.withEmails++;
  }
  await logEvent({ workspaceId, clientId, entityType: "client", entityId: clientId, type: "prospects.imported", payload: result });
  return result;
}
