import { NextResponse, type NextRequest } from "next/server";
import { requireOperator, assertClientInWorkspace } from "@/server/auth/session";
import { oauthClient, createState, GMAIL_SCOPES } from "@/server/integrations/gmail/oauth";

/** Operator clicks "Connect mailbox" for a client → Google consent screen (signed in AS the sender mailbox). */
export async function GET(req: NextRequest) {
  const { user, workspaceId } = await requireOperator();
  const clientId = req.nextUrl.searchParams.get("clientId");
  if (!clientId) return NextResponse.json({ error: "clientId required" }, { status: 400 });
  await assertClientInWorkspace(clientId, workspaceId);

  const url = oauthClient().generateAuthUrl({
    access_type: "offline",
    prompt: "consent select_account", // force refresh_token + let them pick the sender mailbox
    scope: GMAIL_SCOPES,
    include_granted_scopes: true,
    state: createState({ clientId, workspaceId, userId: user.id }),
  });
  return NextResponse.redirect(url);
}
