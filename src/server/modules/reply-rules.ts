import type { ReplyClassification } from "@/server/integrations/ai/classify-reply";

type Rule = { label: ReplyClassification["label"]; test: (t: { from: string; subject: string; body: string }) => boolean; why: string };

const any = (s: string, words: (string | RegExp)[]) => words.some((w) => (typeof w === "string" ? s.includes(w) : w.test(s)));

/** Only the new text, not the quoted thread below it. */
export function newText(body: string): string {
  const lines = body.split(/\r?\n/);
  const cut = lines.findIndex((l) => /^>/.test(l.trim()) || /^on .+wrote:$/i.test(l.trim()) || /^-{2,}\s*original message/i.test(l.trim()) || /^from:\s/i.test(l.trim()));
  return (cut === -1 ? lines : lines.slice(0, cut)).join("\n");
}

const RULES: Rule[] = [
  {
    label: "bounce",
    why: "Delivery failure notice",
    test: ({ from, subject, body }) =>
      /mailer-daemon|postmaster/.test(from) ||
      any(subject, ["undeliverable", "delivery status notification", "mail delivery failed", "delivery failure", "returned mail"]) ||
      any(body, ["address not found", "user unknown", "mailbox unavailable", "recipient address rejected", "does not exist"]),
  },
  {
    label: "out_of_office",
    why: "Auto-reply / out of office",
    test: ({ subject, body }) =>
      any(subject, ["out of office", "out of the office", "automatic reply", "auto-reply", "autoreply", "auto reply", "away from", "on leave", "vacation", "خارج المكتب", "رد تلقائي"]) ||
      any(body, ["i am currently out of the office", "i'm currently out of the office", "i am out of the office", "limited access to email", "on annual leave", "خارج المكتب"]),
  },
  {
    label: "unsubscribe",
    why: "Asked to stop or be removed",
    test: ({ subject, body }) =>
      any(`${subject}\n${body}`, [
        "unsubscribe", "remove me", "take me off", "stop emailing", "stop contacting", "do not contact", "don't contact", "dont contact",
        "do not email", "don't email", "stop sending", "no more emails", "opt out", "opt-out", "spam", "إلغاء الاشتراك", "توقف", "لا تراسل",
      ]),
  },
];

/**
 * Free, rule-based triage used when there is no Claude key (and as a first pass to avoid paying for obvious cases).
 * Anything a rule can't place goes to a human as "other"; the sequence has already stopped on reply.
 */
export function classifyByRules(input: { fromEmail?: string | null; subject?: string | null; replyBody: string }): (ReplyClassification & { model: string }) | null {
  const t = { from: (input.fromEmail ?? "").toLowerCase(), subject: (input.subject ?? "").toLowerCase(), body: newText(input.replyBody).toLowerCase() };
  for (const r of RULES) {
    if (r.test(t)) return { label: r.label, confidence: 0.9, reasoning: r.why, referral: null, returnDate: null, suggestedReply: null, model: "rules" };
  }
  return null;
}

export const NEEDS_HUMAN: ReplyClassification & { model: string } = {
  label: "other", confidence: 0, reasoning: "Needs your label: open it and choose interested, not now, etc.", referral: null, returnDate: null, suggestedReply: null, model: "rules",
};
