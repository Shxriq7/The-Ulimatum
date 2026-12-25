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
  /** Server-only admin key. Used for one thing: creating client logins from invite links. */
  supabaseAdminKey(): string {
    const k = e("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
    if (!k) throw new NotConfiguredError("Invite links", "SUPABASE_SECRET_KEY (or connect Supabase under Vercel → Storage)");
    return k;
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
  /** Claude API is optional: without it, emails come pre-written in the CSV and replies are sorted by rules + a human. */
  aiEnabled(): boolean {
    return Boolean(e("ANTHROPIC_API_KEY"));
  },
  aiModel(): string {
    return e("AI_MODEL") ?? "claude-haiku-5-5";
  },
  /** Hard monthly AI spend cap per client, in USD. */
  aiMonthlyCapUsd(): number {
    const n = Number(e("AI_MONTHLY_CAP_USD") ?? "5");
    return Number.isFinite(n) && n >= 0 ? n : 5;
  },
  /** Paid web search ($10 per 1,000) is off by default; research reads the prospect's own website for free. */
  aiWebSearch(): boolean {
    return e("AI_WEB_SEARCH") === "true";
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
    { name: "Invite links", ok: has(config.supabaseAdminKey), detail: "SUPABASE_SECRET_KEY: lets clients create a login from a link you send them.", required: true },
    { name: "Database", ok: has(config.databaseUrl), detail: "Postgres connection (POSTGRES_URL / DATABASE_URL).", required: true },
    { name: "Encryption key", ok: has(config.encryptionKey), detail: "ENCRYPTION_KEY for OAuth tokens at rest.", required: true },
    { name: "Claude API", ok: config.aiEnabled(), detail: "Optional, paid. Without it: import ready-written emails in the CSV, and label replies yourself (unsubscribes, bounces and out-of-office are caught automatically).", required: false },
    { name: "Background jobs", ok: config.inngestReady(), detail: "Inngest (Vercel Marketplace): scheduled sending + reply sync.", required: true },
    { name: "Gmail OAuth", ok: has(config.google), detail: "GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET to connect mailboxes.", required: false },
    { name: "Live sending", ok: config.sendingEnabled(), detail: "SENDING_ENABLED=true. Off = dry run, nothing leaves.", required: false },
  ];
}

export { NotConfiguredError };
