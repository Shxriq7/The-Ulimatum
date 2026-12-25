import "server-only";

/**
 * Runtime configuration. Every service is optional at boot so the app always renders
 * (the /setup page shows what's missing); each getter throws a clear error when its
 * service is used without being configured.
 *
 * Accepts both our own names and the names the Vercel × Supabase integration injects.
 */
const e = (...keys: string[]) => {
  for (const k of keys) {
    const v = process.env[k];
    if (v && v.trim()) return v.trim();
  }
  return undefined;
};

class NotConfiguredError extends Error {
  constructor(service: string, vars: string) {
    super(`${service} is not configured. Set ${vars} in Vercel → Settings → Environment Variables, then redeploy.`);
    this.name = "NotConfiguredError";
  }
}

/** postgres.js rejects unknown URL params (the Vercel integration adds `supa=...`). Keep only sslmode. */
function cleanDbUrl(raw?: string) {
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    const ssl = u.searchParams.get("sslmode");
    u.search = "";
    if (ssl) u.searchParams.set("sslmode", ssl);
    return u.toString();
  } catch {
    return raw;
  }
}

export const config = {
  appUrl(): string {
    const explicit = e("APP_URL");
    if (explicit) return explicit.replace(/\/$/, "");
    const vercel = e("VERCEL_PROJECT_PRODUCTION_URL");
    if (vercel) return `https://${vercel}`;
    return "http://localhost:3000";
  },
  ownerEmail(): string | undefined {
    return e("OWNER_EMAIL")?.toLowerCase();
  },
  supabase() {
    const url = e("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL");
    const key = e("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY");
    if (!url || !key) throw new NotConfiguredError("Supabase", "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or connect Supabase under Vercel → Storage)");
    return { url, key };
  },
  databaseUrl(): string {
    const url = cleanDbUrl(e("DATABASE_URL", "POSTGRES_URL"));
    if (!url) throw new NotConfiguredError("Database", "DATABASE_URL (or connect Supabase under Vercel → Storage)");
    return url;
  },
  directDatabaseUrl(): string | undefined {
    return cleanDbUrl(e("DIRECT_DATABASE_URL", "POSTGRES_URL_NON_POOLING", "DATABASE_URL", "POSTGRES_URL"));
  },
  encryptionKey(): string {
    const k = e("ENCRYPTION_KEY");
    if (!k) throw new NotConfiguredError("Encryption", "ENCRYPTION_KEY (openssl rand -base64 32)");
    return k;
  },
  google() {
    const clientId = e("GOOGLE_CLIENT_ID");
    const clientSecret = e("GOOGLE_CLIENT_SECRET");
    if (!clientId || !clientSecret) throw new NotConfiguredError("Google OAuth", "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET");
    return { clientId, clientSecret };
  },
  anthropicKey(): string {
    const k = e("ANTHROPIC_API_KEY");
    if (!k) throw new NotConfiguredError("Claude API", "ANTHROPIC_API_KEY");
    return k;
  },
  aiModel(): string {
    return e("AI_MODEL") ?? "claude-opus-5-5";
  },
  /** Inngest Cloud needs an event key in production. Locally the Inngest dev server needs none. */
  inngestReady(): boolean {
    return Boolean(e("INNGEST_EVENT_KEY")) || process.env.NODE_ENV !== "production";
  },
  sendingEnabled(): boolean {
    return e("SENDING_ENABLED") === "true";
  },
};

export type ServiceStatus = { name: string; ok: boolean; detail: string; required: boolean };

function has(fn: () => unknown) {
  try {
    fn();
    return true;
  } catch {
    return false;
  }
}

/** Used by /setup. Never returns secret values. */
export function serviceStatus(): ServiceStatus[] {
  return [
    { name: "Owner email", ok: Boolean(config.ownerEmail()), detail: "OWNER_EMAIL: only this address can claim the workspace.", required: true },
    { name: "Supabase auth", ok: has(config.supabase), detail: "Vercel → Storage → Supabase, or NEXT_PUBLIC_SUPABASE_URL + key.", required: true },
    { name: "Database", ok: has(config.databaseUrl), detail: "Postgres connection (POSTGRES_URL / DATABASE_URL).", required: true },
    { name: "Encryption key", ok: has(config.encryptionKey), detail: "ENCRYPTION_KEY for OAuth tokens at rest.", required: true },
    { name: "Claude API", ok: has(config.anthropicKey), detail: "ANTHROPIC_API_KEY: research, drafting, reply triage.", required: true },
    { name: "Background jobs", ok: config.inngestReady(), detail: "Inngest (Vercel Marketplace): scheduled sending + reply sync.", required: true },
    { name: "Gmail OAuth", ok: has(config.google), detail: "GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET to connect mailboxes.", required: false },
    { name: "Live sending", ok: config.sendingEnabled(), detail: "SENDING_ENABLED=true. Off = dry run, nothing leaves.", required: false },
  ];
}

export { NotConfiguredError };
