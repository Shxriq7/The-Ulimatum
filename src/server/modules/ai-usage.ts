import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { config } from "@/lib/env";

/** USD per million tokens (standard rates, prompts under 100k). Unknown models are priced as Opus to stay on the safe side. */
const PRICES: Record<string, { in: number; out: number }> = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
  "claude-sonnet-5-5": { in: 2, out: 10 },
  "claude-opus-5-5": { in: 4, out: 20 },
};
const WEB_SEARCH_USD = 0.01;

export type Usage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};

export function costMicros(model: string, u: Usage): number {
  const p = PRICES[model] ?? PRICES["claude-opus-5-5"];
  const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1;
  const usd = (input * p.in + (u.output_tokens ?? 0) * p.out) / 1e6 + (u.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD;
  return Math.ceil(usd * 1e6);
}

function monthStart() {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 1));
}

export async function monthSpendUsd(clientId: string): Promise<number> {
  const [r] = await db()
    .select({ micros: sql<number>`coalesce(sum(${schema.aiUsage.costMicros}), 0)::int` })
    .from(schema.aiUsage)
    .where(and(eq(schema.aiUsage.clientId, clientId), gte(schema.aiUsage.createdAt, monthStart())));
  return Number(r?.micros ?? 0) / 1e6;
}

export class SpendCapReached extends Error {}

/** Hard stop before any paid call. The cap is per client per calendar month (AI_MONTHLY_CAP_USD, default $5). */
export async function assertUnderCap(clientId: string) {
  const spent = await monthSpendUsd(clientId);
  const cap = config.aiMonthlyCapUsd();
  if (spent >= cap) {
    throw new SpendCapReached(`AI budget for this client is used up this month ($${spent.toFixed(2)} of $${cap}). Raise AI_MONTHLY_CAP_USD or wait for next month.`);
  }
}

export async function recordUsage(r: { workspaceId: string; clientId: string | null; purpose: string; model: string; usage: Usage }) {
  await db()
    .insert(schema.aiUsage)
    .values({
      workspaceId: r.workspaceId,
      clientId: r.clientId,
      purpose: r.purpose,
      model: r.model,
      inputTokens: (r.usage.input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0),
      outputTokens: r.usage.output_tokens ?? 0,
      webSearches: r.usage.server_tool_use?.web_search_requests ?? 0,
      costMicros: costMicros(r.model, r.usage),
    });
}
