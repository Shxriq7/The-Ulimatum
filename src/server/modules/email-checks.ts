/**
 * The automatic checks every written sequence goes through. On autopilot nobody reads the emails, so a sequence
 * that fails is held and handed back to the writer. Deliberately strict: a rewrite is cheap, a bad email is not.
 */
export type CheckInput = {
  emails: { step: number; subject: string; body: string }[];
  /** Step numbers the campaign has. Every one needs an email, or the sequence would stall half way. */
  steps: number[];
  /** Phrases the client never wants to see (offer.avoid). */
  avoid?: string[];
  brief?: string | null;
  /** Names the greeting may use: the prospect's and the company's. */
  names: (string | null | undefined)[];
  /** Everything we know: offer, brief, research, company. A number that isn't in here was made up. */
  facts: string;
};

const PLACEHOLDER = /\{\{?[^}\n]*\}?\}|\[[^\]\n]{1,40}\]|<[a-z][^>\n]{0,40}>|\bX{2,}\b|\blorem ipsum\b|\bTBD\b|\bTODO\b/i;
const LINK = /\b(?:https?:\/\/|www\.)[^\s)>\]]+/gi;
const OPT_OUT = /\b(?:reply|say|tell me|let me know)\b[^.\n]{0,60}\b(?:no|stop|not)\b|\b(?:won't|will not|not) (?:write|email|contact|message)\b|\bunsubscribe\b|\bopt[- ]out\b/i;
const GREETING = /^\s*(?:hi|hello|hey|dear|salam|assalamu alaikum|as-salamu alaykum)[ ,]+(?:(?:mr|mrs|ms|dr|eng)\.? )?([\p{L}'’-]+)/iu;
const GENERIC = new Set(["there", "team", "sir", "madam", "all", "everyone"]);

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
const numbersIn = (s: string) => [...s.replace(/(\d),(?=\d{3})/g, "$1").matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]);

/** Meeting lengths and clock times are proposals, not claims. */
const withoutTimes = (s: string) =>
  s.replace(/\d+(?:\s*(?:-|–|to|or)\s*\d+)?\s*-?\s*min(?:ute)?s?\b/gi, " ").replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, " ").replace(/\b\d{1,2}:\d{2}\b/g, " ");

/** Plain-language problems, empty when the sequence is good to go. */
export function checkEmails(input: CheckInput, now = new Date()): string[] {
  const problems: string[] = [];
  const known = new Set([...numbersIn(input.facts), String(now.getFullYear()), String(now.getFullYear() + 1)]);
  const names = new Set(input.names.flatMap((n) => flat(n ?? "").split(/[^\p{L}'-]+/u)).filter(Boolean));
  const allowedLinks = flat(input.brief ?? "");

  for (const n of input.steps) if (!input.emails.some((e) => e.step === n)) problems.push(`Email ${n} is missing.`);

  for (const e of input.emails) {
    const at = `Email ${e.step}`;
    const all = `${e.subject}\n${e.body}`;
    const n = words(e.body);
    if (e.step === 1 && !e.subject.trim()) problems.push(`${at} has no subject.`);
    if (e.subject.length > 90) problems.push(`${at}: the subject is too long.`);
    if (e.step === 1 ? n < 30 || n > 180 : n < 8 || n > 120) problems.push(`${at} is ${n} words. Aim for ${e.step === 1 ? "60 to 120" : "30 to 70"}.`);

    const blank = all.match(PLACEHOLDER);
    if (blank) problems.push(`${at} has an unfilled blank: ${blank[0]}`);

    for (const [raw] of all.matchAll(LINK)) {
      const link = flat(raw).replace(/[.,;!?]+$/, "");
      if (!allowedLinks.includes(link)) problems.push(`${at} has a link that isn't in the campaign brief: ${raw}`);
    }

    for (const phrase of input.avoid ?? []) {
      const p = flat(phrase).trim();
      if (p && flat(all).includes(p)) problems.push(`${at} says something the client told us never to say: "${phrase}"`);
    }

    const invented = [...new Set(numbersIn(withoutTimes(all)))].filter((x) => !known.has(x));
    if (invented.length) problems.push(`${at} uses numbers that aren't in the offer, brief or research: ${invented.join(", ")}`);

    const greeted = flat(e.body).match(GREETING)?.[1];
    if (greeted && !GENERIC.has(greeted) && !names.has(greeted)) problems.push(`${at} greets "${greeted}", which isn't this prospect's name.`);

    if (e.step === 1 && !OPT_OUT.test(flat(e.body))) problems.push(`${at} needs an easy way out, such as "If it's not for you, reply no and I won't write again."`);
  }
  return problems;
}
