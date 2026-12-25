import { NextResponse, type NextRequest } from "next/server";
import { requireOperator } from "@/server/auth/session";
import { oauthClient, verifyState } from "@/server/integrations/gmail/oauth";
import { encrypt } from "@/lib/crypto";
import { config } from "@/lib/env";
import { db, schema } from "@/server/db";
import { logEvent } from "@/server/modules/events";

export async function GET(req: NextRequest) {
  const { user, workspaceId } = await requireOperator();
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!code || !state) return NextResponse.json({ error: req.nextUrl.searchParams.get("error") ?? "missing code" }, { status: 400 });

  const s = verifyState(state);
  if (s.userId !== user.id || s.workspaceId !== workspaceId) return NextResponse.json({ error: "state mismatch" }, { status: 403 });

  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) return NextResponse.json({ error: "No refresh token returned. Remove app access in the Google account and retry." }, { status: 400 });
  const ticket = await client.verifyIdToken({ idToken: tokens.id_token!, audience: config.google().clientId });
  const email = ticket.getPayload()?.email?.toLowerCase();
  if (!email) return NextResponse.json({ error: "Could not read mailbox email" }, { status: 400 });

  const [mailbox] = await db()
    .insert(schema.mailboxes)
    .values({
      workspaceId,
      clientId: s.clientId,
      email,
      status: "warming",
      encryptedRefreshToken: encrypt(tokens.refresh_token),
      scopes: tokens.scope?.split(" "),
    })
    .onConflictDoUpdate({
      target: schema.mailboxes.email,
      set: { encryptedRefreshToken: encrypt(tokens.refresh_token), status: "warming", lastError: null, scopes: tokens.scope?.split(" ") },
    })
    .returning({ id: schema.mailboxes.id });

  await logEvent({ workspaceId, clientId: s.clientId, entityType: "mailbox", entityId: mailbox.id, type: "mailbox.connected", actor: user.id });
  return NextResponse.redirect(new URL(`/ops?connected=${encodeURIComponent(email)}`, req.url));
}
