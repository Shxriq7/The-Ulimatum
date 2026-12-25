import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { anthropic, model } from "./client";

/**
 * One call per prospect at campaign-prep time: research the company on the web, then write
 * the whole sequence (first email + follow-ups). Output is saved and reviewed by a human; it is
 * never regenerated at send time.
 */

export const DraftOutput = z.object({
  research: z.object({
    summary: z.string(),
    personalizationHooks: z.array(z.string()),
    sources: z.array(z.object({ url: z.string(), note: z.string().optional() })),
    fitScore: z.number().describe("0-10: how well this prospect fits the ICP"),
    fitReason: z.string(),
  }),
  emails: z.array(z.object({ step: z.number(), subject: z.string(), body: z.string() })),
});
export type DraftOutput = z.infer<typeof DraftOutput>;

const SAVE_TOOL: Anthropic.Tool = {
  name: "save_sequence",
  description: "Save the research findings and the finished email sequence. Call exactly once, after researching.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["research", "emails"],
    properties: {
      research: {
        type: "object",
        additionalProperties: false,
        required: ["summary", "personalizationHooks", "sources", "fitScore", "fitReason"],
        properties: {
          summary: { type: "string", description: "3-5 sentences: what the company does, who they serve, anything recent." },
          personalizationHooks: { type: "array", items: { type: "string" }, description: "Specific, verifiable facts usable in the email." },
          sources: {
            type: "array",
            items: { type: "object", additionalProperties: false, required: ["url", "note"], properties: { url: { type: "string" }, note: { type: "string" } } },
          },
          fitScore: { type: "number", description: "0-10 fit against the ICP." },
          fitReason: { type: "string" },
        },
      },
      emails: {
        type: "array",
        description: "One entry per sequence step, in order.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["step", "subject", "body"],
          properties: {
            step: { type: "integer" },
            subject: { type: "string", description: "Short, lowercase-friendly, no clickbait. Follow-ups usually reuse step 1's subject." },
            body: { type: "string", description: "Plain text. No signature (it is appended automatically)." },
          },
        },
      },
    },
  },
};

const SYSTEM = `You are a senior B2B outbound copywriter and researcher working for a lead-generation agency.
For each prospect you:
1. Research the prospect's company with web search (their website first, then news, LinkedIn company page, directories). Keep it to what you can verify. Record source URLs.
2. Write a short cold email sequence on behalf of OUR CLIENT (the sender), following the campaign brief.

Writing rules:
- Plain text, 60-120 words for the first email, 30-70 words for follow-ups. No links unless the brief gives one. No images, no HTML.
- Open with something specific and true about THEM (from research), not about us. No "I hope this email finds you well".
- One clear, low-friction call to action (a short call, or "worth a look?").
- Sound like a real person writing one email. No hype words, no exclamation marks, no emojis, no fake familiarity.
- Follow-ups add a new angle or a useful detail; never "just bumping this".
- Never invent facts, clients, numbers or claims about the sender that are not in the offer.
- If research finds nothing specific, keep it honest and general rather than making something up.
- Match the language the prospect most likely prefers (default English).
When finished, call save_sequence exactly once.`;

export type DraftInput = {
  client: { name: string; website?: string | null; offer?: unknown; icp?: unknown };
  campaign: { name: string; brief?: string | null };
  steps: { stepNumber: number; delayDays: number; subjectTemplate?: string | null; bodyTemplate?: string | null }[];
  prospect: { email: string; firstName?: string | null; lastName?: string | null; title?: string | null; linkedinUrl?: string | null; notes?: string | null };
  company?: { name?: string | null; domain?: string | null; industry?: string | null; city?: string | null; country?: string | null } | null;
  senderName?: string | null;
};

export async function researchAndDraft(input: DraftInput): Promise<DraftOutput & { model: string }> {
  const m = model();
  const user = [
    `<our_client name="${input.client.name}" website="${input.client.website ?? ""}">\n${JSON.stringify({ offer: input.client.offer, icp: input.client.icp }, null, 2)}\n</our_client>`,
    `<sender_name>${input.senderName ?? "(use no name)"}</sender_name>`,
    `<campaign name="${input.campaign.name}">\n${input.campaign.brief ?? "(no extra brief)"}\n</campaign>`,
    `<sequence>\n${input.steps
      .map((s) => `Step ${s.stepNumber} (sent ${s.stepNumber === 1 ? "first" : `${s.delayDays} days after the previous step, if no reply`})${s.subjectTemplate || s.bodyTemplate ? `\nGuidance/template: ${s.subjectTemplate ?? ""}\n${s.bodyTemplate ?? ""}` : ""}`)
      .join("\n\n")}\n</sequence>`,
    `<prospect>\n${JSON.stringify({ ...input.prospect, company: input.company }, null, 2)}\n</prospect>`,
  ].join("\n\n");

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: user }];
  const tools: Anthropic.ToolUnion[] = [
    { type: "web_search_20260318", name: "web_search", max_uses: 4 },
    SAVE_TOOL,
  ];

  // Server-side web search may pause long turns (pause_turn): continue up to a few times.
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await anthropic().messages.create({
      model: m,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      tools,
      messages,
    });
    if (res.stop_reason === "refusal") throw new Error("The model declined to draft for this prospect.");
    const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === "save_sequence");
    if (call) {
      const parsed = DraftOutput.safeParse(call.input);
      if (!parsed.success) throw new Error(`Draft output did not validate: ${parsed.error.message}`);
      return { ...parsed.data, model: m };
    }
    if (res.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: res.content });
      continue;
    }
    // Model finished without saving: nudge once.
    messages.push({ role: "assistant", content: res.content });
    messages.push({ role: "user", content: "Please call save_sequence now with your research and the full sequence." });
  }
  throw new Error("The model did not return a sequence.");
}
