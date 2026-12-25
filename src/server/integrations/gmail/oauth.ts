import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { config } from "@/lib/env";
import { decrypt } from "@/lib/crypto";

/**
 * Least privilege: send + read (read is needed to detect & classify replies).
 * NOTE: gmail.readonly is a Google "restricted" scope. Fine for our own/pilot client
 * mailboxes (app in Testing or unverified-Production with <100 users). A public SaaS launch
 * needs Google verification + a security assessment. See docs/SETUP.md.
 */
export const GMAIL_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
];

export function redirectUri() {
  return `${config.appUrl()}/api/google/oauth/callback`;
}

export function oauthClient() {
  const g = config.google();
  return new OAuth2Client({ clientId: g.clientId, clientSecret: g.clientSecret, redirectUri: redirectUri() });
}

/** OAuth client authorised as a specific mailbox. Access tokens are refreshed automatically. */
export function oauthClientForMailbox(encryptedRefreshToken: string) {
  const c = oauthClient();
  c.setCredentials({ refresh_token: decrypt(encryptedRefreshToken) });
  return c;
}

// --- Signed, expiring `state` param so a callback can't be forged or replayed into another client ---

type State = { clientId: string; workspaceId: string; userId: string; exp: number; n: string };

function sign(data: string) {
  return createHmac("sha256", config.encryptionKey()).update(data).digest("base64url");
}

export function createState(s: Omit<State, "exp" | "n">): string {
  const body = Buffer.from(
    JSON.stringify({ ...s, exp: Date.now() + 10 * 60_000, n: randomBytes(8).toString("hex") }),
  ).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verifyState(state: string): State {
  const [body, sig] = state.split(".");
  if (!body || !sig) throw new Error("Bad state");
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new Error("Bad state signature");
  const parsed = JSON.parse(Buffer.from(body, "base64url").toString()) as State;
  if (parsed.exp < Date.now()) throw new Error("State expired");
  return parsed;
}
