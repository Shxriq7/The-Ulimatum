import "server-only";
import { z } from "zod";

/**
 * Single source of truth for server env vars. Validated lazily on first access so
 * `next build` works without secrets, but any code path that needs a var fails loudly.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),

  // Supabase
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  DATABASE_URL: z.string().min(1),

  // Encryption of OAuth tokens at rest (32 bytes, base64). Generate: openssl rand -base64 32
  ENCRYPTION_KEY: z.string().min(40),

  // Google OAuth (Gmail sending + reply sync)
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),

  // AI
  ANTHROPIC_API_KEY: z.string().min(1),
  AI_MODEL: z.string().default("claude-opus-5-5"),

  // Jobs
  INNGEST_EVENT_KEY: z.string().optional(),
  INNGEST_SIGNING_KEY: z.string().optional(),

  // Safety switch: nothing leaves the building unless this is exactly "true".
  SENDING_ENABLED: z.enum(["true", "false"]).default("false"),

  // Where "interested reply" alerts go until we have in-app notifications.
  ALERT_EMAIL: z.email().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
      throw new Error(`Invalid environment variables:\n${issues}\nSee .env.example`);
    }
    cached = parsed.data;
  }
  return cached;
}
