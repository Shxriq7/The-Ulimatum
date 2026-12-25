import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { config } from "@/lib/env";

let client: Anthropic | undefined;

export function anthropic() {
  client ??= new Anthropic({ apiKey: config.anthropicKey() });
  return client;
}

export function model() {
  return config.aiModel();
}
