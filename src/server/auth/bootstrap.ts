import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { config } from "@/lib/env";

/** May this email request a magic link? Sign-up is closed except for the owner and invited people. */
export async function canSignIn(email: string): Promise<boolean> {
  const addr = email.trim().toLowerCase();
  if (addr === config.ownerEmail()) return true;
  const d = db();
  const [profile] = await d.select({ id: schema.profiles.id }).from(schema.profiles).where(eq(schema.profiles.email, addr)).limit(1);
  if (profile) return true;
  const [invite] = await d.select({ id: schema.invites.id }).from(schema.invites).where(eq(schema.invites.email, addr)).limit(1);
  return Boolean(invite);
}

/**
 * After a successful sign-in: make sure the profile exists, give the owner their workspace,
 * and turn pending invites into memberships.
 */
export async function onSignedIn(user: { id: string; email?: string | null }) {
  const email = user.email?.toLowerCase();
  if (!email) return;
  const d = db();
  await d.insert(schema.profiles).values({ id: user.id, email }).onConflictDoNothing();

  if (email === config.ownerEmail()) {
    const [ws] = await d
      .insert(schema.workspaces)
      .values({ name: "The Ultimatum", slug: "the-ultimatum" })
      .onConflictDoUpdate({ target: schema.workspaces.slug, set: { slug: "the-ultimatum" } })
      .returning({ id: schema.workspaces.id });
    await d.insert(schema.workspaceMembers).values({ workspaceId: ws.id, userId: user.id, role: "owner" }).onConflictDoNothing();
  }

  const pending = await d
    .select()
    .from(schema.invites)
    .where(and(eq(schema.invites.email, email), isNull(schema.invites.acceptedAt)));
  for (const inv of pending) {
    if (inv.clientId) {
      await d.insert(schema.clientUsers).values({ workspaceId: inv.workspaceId, clientId: inv.clientId, userId: user.id }).onConflictDoNothing();
    } else {
      await d.insert(schema.workspaceMembers).values({ workspaceId: inv.workspaceId, userId: user.id, role: inv.role }).onConflictDoNothing();
    }
    await d.update(schema.invites).set({ acceptedAt: new Date() }).where(eq(schema.invites.id, inv.id));
  }
}

/** Where to send a user after login. */
export async function homeFor(userId: string): Promise<string> {
  const d = db();
  const [m] = await d.select({ id: schema.workspaceMembers.id }).from(schema.workspaceMembers).where(eq(schema.workspaceMembers.userId, userId)).limit(1);
  if (m) return "/ops";
  const [c] = await d.select({ id: schema.clientUsers.id }).from(schema.clientUsers).where(eq(schema.clientUsers.userId, userId)).limit(1);
  if (c) return "/portal";
  return "/login?error=no_access";
}
