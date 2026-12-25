import "server-only";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { anthropic, model } from "./client";

export const ReplyClassification = z.object({
  label: z.enum([
    "interested",
    "question",
    "not_now",
    "not_interested",
    "unsubscribe",
    "out_of_office",
    "bounce",
    "wrong_person",
    "other",
  ]),
  confidence: z.number().describe("0 to 1"),
  reasoning: z.string().describe("One or two sentences on why."),
  referral: z.string().nullable().describe("If they point to another person, that person's name/email, else null."),
  returnDate: z.string().nullable().describe("For out-of-office / not-now: ISO date they suggest following up, else null."),
  suggestedReply: z.string().nullable().describe("Short, human draft reply for the operator to edit. Null for unsubscribe/bounce/OOO."),
});
export type ReplyClassification = z.infer<typeof ReplyClassification>;

// Stable system prompt (kept byte-identical across calls so it can be prompt-cached).
const SYSTEM = `You triage replies to B2B cold outreach emails for a lead-generation agency.
Classify the prospect's reply into exactly one label:
- interested: wants a call/demo/more info, or asks about price/next steps in a positive way.
- question: asks a genuine question but intent is unclear.
- not_now: open but timing is wrong ("next quarter", "busy now").
- not_interested: clear no.
- unsubscribe: asks to stop/remove/not be contacted. Any hostile "stop emailing" is unsubscribe.
- out_of_office: auto-reply / vacation responder.
- bounce: delivery failure / mailbox not found.
- wrong_person: says they're not the right contact (capture referral if given).
- other: anything else.
Rules: when unsure between interested and question, choose question. Never invent facts.
Ignore quoted earlier messages below the reply; judge only the new text. Replies may be in English or Arabic.
The suggested reply must be brief, warm, plain text, and propose one clear next step.`;

export async function classifyReply(input: {
  originalSubject?: string | null;
  originalBody?: string | null;
  replyBody: string;
  clientOffer?: string | null;
}): Promise<ReplyClassification & { model: string; usage?: import("./draft").TokenUsage | null }> {
  const m = model();
  const res = await anthropic().messages.parse({
    model: m,
    max_tokens: 2000,
    // Simple triage: low effort keeps it fast and cheap.
    output_config: { effort: "low", format: zodOutputFormat(ReplyClassification) },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: [
          input.clientOffer ? `<our_offer>\n${input.clientOffer}\n</our_offer>` : "",
          `<our_email subject="${input.originalSubject ?? ""}">\n${input.originalBody ?? "(not available)"}\n</our_email>`,
          `<their_reply>\n${input.replyBody.slice(0, 20_000)}\n</their_reply>`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
  });

  const usage = {
    input_tokens: res.usage.input_tokens,
    output_tokens: res.usage.output_tokens,
    cache_creation_input_tokens: res.usage.cache_creation_input_tokens ?? 0,
    cache_read_input_tokens: res.usage.cache_read_input_tokens ?? 0,
    server_tool_use: { web_search_requests: 0 },
  };
  if (res.stop_reason === "refusal" || !res.parsed_output) {
    // Fail safe: a human looks at it.
    return { label: "other", confidence: 0, reasoning: `Model did not classify (stop_reason=${res.stop_reason}).`, referral: null, returnDate: null, suggestedReply: null, model: m, usage };
  }
  return { ...res.parsed_output, model: m, usage };
}
