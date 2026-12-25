import { z } from "zod";

/**
 * The client profile, as one flat form. Shared by the portal UI and the server.
 * Stored in clients.name / website / offer / icp, plus client-scoped suppressions for doNotContact,
 * which is exactly what the chat connection reads (src/server/modules/agent.ts).
 */

const text = (max: number) => z.string().trim().max(max, `Keep this under ${max} characters.`);
const list = (max = 20, each = 300) =>
  z
    .array(z.string())
    .transform((a) => [...new Set(a.map((s) => s.trim()).filter(Boolean))])
    .pipe(z.array(z.string().max(each, `Keep each line under ${each} characters.`)).max(max, `${max} at most.`));

/** "acme.com" → "https://acme.com". Only real http(s) addresses pass. */
const website = text(300).transform((v, ctx) => {
  if (!v) return "";
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
    if (!/^https?:$/.test(u.protocol) || !/\.[a-z]{2,}$/i.test(u.hostname) || u.username) throw new Error();
    return u.toString().replace(/\/$/, "");
  } catch {
    ctx.addIssue({ code: "custom", message: "That doesn't look like a website. Try something like acme.com." });
    return z.NEVER;
  }
});

const PUBLIC_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com"]);
const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

/** One do-not-contact line → a lowercase email or bare domain, or null if it's neither. */
export function parseDoNotContact(line: string): string | null {
  const v = line.trim().toLowerCase();
  if (v.includes("@") && !v.startsWith("@")) return z.email().safeParse(v).success ? v : null;
  const host = v.replace(/^@/, "").replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "");
  return DOMAIN.test(host) && !PUBLIC_MAIL.has(host) ? host : null;
}

const doNotContact = z.array(z.string().max(400)).max(5000, "5,000 lines at most. Send us the full list instead.").transform((lines, ctx) => {
  const out = new Set<string>();
  const bad: string[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const v = parseDoNotContact(line);
    if (v) out.add(v);
    else bad.push(line.trim());
  }
  if (bad.length) {
    const more = bad.length > 3 ? ` and ${bad.length - 3} more` : "";
    ctx.addIssue({ code: "custom", message: `Use a company website or a full email address. Please fix: ${bad.slice(0, 3).join(", ")}${more}.` });
    return z.NEVER;
  }
  return [...out];
});

export const PROFILE_FIELDS = {
  name: text(120).min(1, "What's the company called?"),
  website,
  about: text(800),
  summary: text(1200),
  valueProps: list(),
  callToAction: text(200),
  markets: list(),
  industries: list(30),
  companySizes: list(),
  roles: list(30),
  qualificationCriteria: list(),
  proofPoints: list(),
  tone: text(500),
  avoid: list(),
  exclusions: list(),
  doNotContact,
};

export type FieldName = keyof typeof PROFILE_FIELDS;
export type Profile = { [K in FieldName]: z.output<(typeof PROFILE_FIELDS)[K]> };
export type FieldErrors = Partial<Record<FieldName, string>>;

export type StepId = "company" | "offer" | "customers" | "proof" | "tone" | "exclusions";

/** The guided setup, in order. `required` must be answered before setup can finish. */
export const STEPS: { id: StepId; label: string; title: string; intro: string; fields: FieldName[]; required: Partial<Record<FieldName, string>> }[] = [
  {
    id: "company",
    label: "Company",
    title: "Tell us about your company",
    intro: "The basics. This is how we introduce you.",
    fields: ["name", "website", "about"],
    required: { name: "What's the company called?" },
  },
  {
    id: "offer",
    label: "Offer",
    title: "What do you sell?",
    intro: "Say it the way you'd say it to a customer across the table.",
    fields: ["summary", "valueProps", "callToAction"],
    required: { summary: "We can't write a single email without this one." },
  },
  {
    id: "customers",
    label: "Customers",
    title: "Who should we write to?",
    intro: "Think of your best customer. We'll look for more companies like them.",
    fields: ["markets", "industries", "roles", "companySizes", "qualificationCriteria"],
    required: { markets: "Pick at least one place.", industries: "Pick at least one kind of business.", roles: "Pick at least one role." },
  },
  {
    id: "proof",
    label: "Proof",
    title: "Why should they believe you?",
    intro: "Real customers, real numbers, real credentials. We only use what you write here, and we never add to it.",
    fields: ["proofPoints"],
    required: {},
  },
  {
    id: "tone",
    label: "Tone",
    title: "How should you sound?",
    intro: "The emails go out in your name, so they should sound like you.",
    fields: ["tone", "avoid"],
    required: { tone: "Pick one, or describe it in your own words." },
  },
  {
    id: "exclusions",
    label: "Do not contact",
    title: "Who should never hear from us?",
    intro: "Current customers, partners, competitors, that one supplier. Nobody on this list gets an email.",
    fields: ["exclusions", "doNotContact"],
    required: {},
  },
];

export const isEmpty = (v: string | string[] | undefined) => !v || (Array.isArray(v) ? !v.some((s) => s.trim()) : !v.trim());

/** Required answers still missing, optionally for one step only. */
export function missingAnswers(p: Partial<Record<FieldName, string | string[]>>, step?: StepId): FieldErrors {
  const out: FieldErrors = {};
  for (const s of STEPS) {
    if (step && s.id !== step) continue;
    for (const [f, msg] of Object.entries(s.required) as [FieldName, string][]) if (isEmpty(p[f])) out[f] = msg;
  }
  return out;
}
