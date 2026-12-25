import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull, ne, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/server/db";
import { config } from "@/lib/env";
import type { AuthAdmin } from "@/server/auth/admin";
import type { ClientScope } from "./profile";
import { logEvent } from "./events";

const L = schema.accessLinks;
const DAYS = 7;
export const MIN_PASSWORD = 10;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const usable = () => and(isNull(L.usedAt), isNull(L.revokedAt), gt(L.expiresAt, new Date()));

const isPortalUser = async (s: ClientScope, userId: string) => {
  const u = schema.clientUsers;
  const [row] = await db().select({ id: u.id }).from(u).where(and(eq(u.userId, userId), eq(u.clientId, s.clientId), eq(u.workspaceId, s.workspaceId))).limit(1);
  return Boolean(row);
};
const isStaff = async (userId: string) => {
  const m = schema.workspaceMembers;
  const [row] = await db().select({ id: m.id }).from(m).where(eq(m.userId, userId)).limit(1);
  return Boolean(row);
};

/** Returns the raw token once. `userId` makes it a new-password link for that portal user. */
export async function createAccessLink(s: ClientScope, actor: string, userId?: string | null) {
  if (userId) {
    if (!(await isPortalUser(s, userId))) throw new Error("That person has no access to this client.");
    if (await isStaff(userId)) throw new Error("Staff accounts sign in by email link.");
  }
  const token = randomBytes(32).toString("base64url");
  await db().insert(L).values({ ...s, userId: userId ?? null, tokenHash: hash(token), createdBy: actor, expiresAt: new Date(Date.now() + DAYS * 86_400_000) });
  await logEvent({ ...s, entityType: "client", entityId: s.clientId, type: userId ? "access_link.password_created" : "access_link.invite_created", actor });
  return token;
}

export function openAccessLinks(s: ClientScope) {
  return db()
    .select({ id: L.id, userId: L.userId, expiresAt: L.expiresAt })
    .from(L)
    .where(and(eq(L.workspaceId, s.workspaceId), eq(L.clientId, s.clientId), usable()))
    .orderBy(desc(L.createdAt));
}

export async function revokeAccessLink(workspaceId: string, id: string) {
  await db().update(L).set({ revokedAt: new Date() }).where(and(eq(L.id, id), eq(L.workspaceId, workspaceId), isNull(L.usedAt)));
}

/**
 * Takes away portal access and cancels any password link still out there for them.
 * A login that opens nothing else is deleted, so the same email can be invited again.
 */
export async function removePortalUser(s: ClientScope, userId: string, actor: string, auth: AuthAdmin) {
  if (!(await isPortalUser(s, userId))) return;
  const u = schema.clientUsers;
  await db().delete(u).where(and(eq(u.userId, userId), eq(u.clientId, s.clientId), eq(u.workspaceId, s.workspaceId)));
  await db().update(L).set({ revokedAt: new Date() }).where(and(eq(L.workspaceId, s.workspaceId), eq(L.clientId, s.clientId), eq(L.userId, userId), isNull(L.usedAt)));
  await logEvent({ ...s, entityType: "client", entityId: s.clientId, type: "portal_user.removed", actor, payload: { userId } });
  const [elsewhere] = await db().select({ id: u.id }).from(u).where(eq(u.userId, userId)).limit(1);
  if (!elsewhere && !(await isStaff(userId))) await auth.deleteUser(userId);
}

export async function hasPortalLogin(email: string) {
  const [row] = await db()
    .select({ id: schema.clientUsers.id })
    .from(schema.clientUsers)
    .innerJoin(schema.profiles, eq(schema.profiles.id, schema.clientUsers.userId))
    .where(eq(schema.profiles.email, email.trim().toLowerCase()))
    .limit(1);
  return Boolean(row);
}

/** What the page behind a link shows. Reading never uses the link up: chat apps open links to preview them. */
export async function readAccessLink(token: string) {
  const [row] = await db()
    .select({ clientName: schema.clients.name, email: schema.profiles.email })
    .from(L)
    .innerJoin(schema.clients, eq(schema.clients.id, L.clientId))
    .leftJoin(schema.profiles, eq(schema.profiles.id, L.userId))
    .where(and(eq(L.tokenHash, hash(token)), usable()))
    .limit(1);
  return row ?? null;
}

const REJECT = {
  gone: "This link no longer works. Ask for a new one.",
  taken: "That email already has a login. Sign in with it, or use a different email.",
  weak: `Choose a stronger password: at least ${MIN_PASSWORD} characters, and not a common one.`,
  failed: "Something went wrong on our side. Your link still works, so try again.",
};

/**
 * Use a link: create the login (or set a new password) and return the email to sign in with.
 * Whoever holds the link picks the email and nobody verifies it, so it must never match the owner,
 * a pending invite to anything else, or an existing account. Otherwise a client link could be turned into someone else's access.
 */
export async function acceptAccessLink(token: string, input: { email: string; password: string }, auth: AuthAdmin): Promise<{ email: string } | { error: string }> {
  if (input.password.length < MIN_PASSWORD) return { error: REJECT.weak };
  if (input.password.length > 72) return { error: "Use 72 characters or fewer." };
  const d = db();
  const [link] = await d.select().from(L).where(and(eq(L.tokenHash, hash(token)), usable())).limit(1);
  if (!link) return { error: REJECT.gone };
  const scope = { workspaceId: link.workspaceId, clientId: link.clientId };

  const email = input.email.trim().toLowerCase();
  if (!link.userId) {
    if (!z.email().safeParse(email).success) return { error: "Enter a valid email." };
    const [[profile], [invite]] = await Promise.all([
      d.select({ id: schema.profiles.id }).from(schema.profiles).where(eq(schema.profiles.email, email)).limit(1),
      d
        .select({ id: schema.invites.id })
        .from(schema.invites)
        .where(and(eq(schema.invites.email, email), isNull(schema.invites.acceptedAt), or(isNull(schema.invites.clientId), ne(schema.invites.clientId, link.clientId))))
        .limit(1),
    ]);
    if (email === config.ownerEmail() || profile || invite) return { error: REJECT.taken };
  }

  // Claim before doing anything, so two submits can't both get through.
  const claimed = await d.update(L).set({ usedAt: new Date() }).where(and(eq(L.id, link.id), usable())).returning({ id: L.id });
  if (!claimed.length) return { error: REJECT.gone };
  const release = () => d.update(L).set({ usedAt: null }).where(eq(L.id, link.id));

  if (link.userId) {
    const [p] = await d.select({ email: schema.profiles.email }).from(schema.profiles).where(eq(schema.profiles.id, link.userId));
    if (!p || !(await isPortalUser(scope, link.userId)) || (await isStaff(link.userId))) return { error: REJECT.gone };
    const { error } = await auth.setPassword(link.userId, input.password);
    if (error) { await release(); return { error: error === "weak_password" ? REJECT.weak : REJECT.failed }; }
    await logEvent({ ...scope, entityType: "client", entityId: scope.clientId, type: "access_link.password_set", actor: link.userId });
    return { email: p.email };
  }

  const user = await auth.createUser(email, input.password);
  if ("error" in user) {
    await release();
    return { error: user.error === "exists" ? REJECT.taken : user.error === "weak_password" ? REJECT.weak : REJECT.failed };
  }
  try {
    await d.transaction(async (tx) => {
      await tx.insert(schema.profiles).values({ id: user.id, email }).onConflictDoNothing(); // a DB trigger usually got there first
      await tx.insert(schema.clientUsers).values({ ...scope, userId: user.id });
    });
  } catch (e) {
    console.error("[access-links] could not attach login", e);
    await auth.deleteUser(user.id);
    await release();
    return { error: REJECT.failed };
  }
  await logEvent({ ...scope, entityType: "client", entityId: scope.clientId, type: "access_link.accepted", actor: user.id });
  return { email };
}
