import "server-only";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { db, schema } from "@/server/db";
import { supabaseServer } from "./supabase-server";

/** Returns the signed-in Supabase user or null. Uses getUser() (verifies the JWT), never getSession(). */
export async function currentUser() {
  await connection(); // the Supabase client reads the clock, which isn't allowed while prerendering
  let supabase;
  try {
    supabase = await supabaseServer();
  } catch {
    redirect("/setup"); // Supabase not configured yet
  }
  const { data } = await supabase.auth.getUser();
  return data.user ?? null;
}

/**
 * Gate for the internal ops console. Returns the user's workspace membership.
 * Every operator query should be scoped with the returned workspaceId.
 */
export async function requireOperator() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const [membership] = await db()
    .select()
    .from(schema.workspaceMembers)
    .where(eq(schema.workspaceMembers.userId, user.id))
    .limit(1);
  if (!membership) redirect("/portal");
  return { user, workspaceId: membership.workspaceId, role: membership.role };
}

/** Same as requireOperator but returns null instead of redirecting (for route handlers). */
export async function operatorOrNull() {
  const user = await currentUser();
  if (!user) return null;
  const [membership] = await db().select().from(schema.workspaceMembers).where(eq(schema.workspaceMembers.userId, user.id)).limit(1);
  if (!membership) return null;
  return { user, workspaceId: membership.workspaceId, role: membership.role };
}

/** Gate for the customer portal. */
export async function requireClientUser() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const [link] = await db()
    .select()
    .from(schema.clientUsers)
    .where(eq(schema.clientUsers.userId, user.id))
    .limit(1);
  if (!link) {
    // The installed app opens /portal for everyone, so send staff on to their console.
    const [staff] = await db().select({ id: schema.workspaceMembers.id }).from(schema.workspaceMembers).where(eq(schema.workspaceMembers.userId, user.id)).limit(1);
    redirect(staff ? "/ops" : "/login?error=no_access");
  }
  return { user, clientId: link.clientId, workspaceId: link.workspaceId };
}

/** Throws unless `clientId` belongs to `workspaceId`. Call before acting on a client id from user input. */
export async function assertClientInWorkspace(clientId: string, workspaceId: string) {
  const [row] = await db()
    .select({ id: schema.clients.id })
    .from(schema.clients)
    .where(and(eq(schema.clients.id, clientId), eq(schema.clients.workspaceId, workspaceId)))
    .limit(1);
  if (!row) throw new Error("Client not found in workspace");
}
