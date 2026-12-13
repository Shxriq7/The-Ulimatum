import "server-only";
import { gmail, type gmail_v1 } from "@googleapis/gmail";
import { oauthClientForMailbox } from "./oauth";
import { buildMime, toGmailRaw, type OutgoingEmail } from "./mime";

export function gmailFor(encryptedRefreshToken: string) {
  return gmail({ version: "v1", auth: oauthClientForMailbox(encryptedRefreshToken) });
}

export async function sendEmail(api: gmail_v1.Gmail, email: OutgoingEmail, threadId?: string) {
  const res = await api.users.messages.send({
    userId: "me",
    requestBody: { raw: toGmailRaw(buildMime(email)), threadId },
  });
  const id = res.data.id!;
  // Fetch the RFC Message-ID so follow-ups can thread properly (In-Reply-To / References).
  const meta = await api.users.messages.get({ userId: "me", id, format: "metadata", metadataHeaders: ["Message-ID"] });
  const rfcMessageId = meta.data.payload?.headers?.find((h) => h.name?.toLowerCase() === "message-id")?.value ?? undefined;
  return { gmailMessageId: id, gmailThreadId: res.data.threadId!, rfcMessageId };
}

export type InboundMessage = {
  gmailMessageId: string;
  gmailThreadId: string;
  from: string;
  to: string;
  subject: string;
  bodyText: string;
  receivedAt: Date;
  headers: Record<string, string>;
};

/**
 * Incremental sync via Gmail history API. First call (no cursor) just returns the current
 * historyId so we only process mail that arrives after the mailbox was connected.
 */
export async function fetchNewInbound(api: gmail_v1.Gmail, startHistoryId?: string | null) {
  if (!startHistoryId) {
    const profile = await api.users.getProfile({ userId: "me" });
    return { messages: [] as InboundMessage[], historyId: profile.data.historyId! };
  }
  const ids = new Set<string>();
  let pageToken: string | undefined;
  let latest = startHistoryId;
  do {
    const res = await api.users.history.list({
      userId: "me",
      startHistoryId,
      historyTypes: ["messageAdded"],
      labelId: "INBOX",
      pageToken,
    });
    for (const h of res.data.history ?? []) for (const m of h.messagesAdded ?? []) if (m.message?.id) ids.add(m.message.id);
    latest = res.data.historyId ?? latest;
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);

  const messages: InboundMessage[] = [];
  for (const id of ids) {
    const { data } = await api.users.messages.get({ userId: "me", id, format: "full" });
    if (data.labelIds?.includes("SENT")) continue;
    const headers = Object.fromEntries((data.payload?.headers ?? []).map((h) => [h.name!.toLowerCase(), h.value ?? ""]));
    messages.push({
      gmailMessageId: data.id!,
      gmailThreadId: data.threadId!,
      from: headers["from"] ?? "",
      to: headers["to"] ?? "",
      subject: headers["subject"] ?? "",
      bodyText: extractText(data.payload) || data.snippet || "",
      receivedAt: new Date(Number(data.internalDate ?? Date.now())),
      headers,
    });
  }
  return { messages, historyId: latest };
}

function extractText(part?: gmail_v1.Schema$MessagePart): string {
  if (!part) return "";
  if (part.mimeType === "text/plain" && part.body?.data) return Buffer.from(part.body.data, "base64url").toString("utf8");
  for (const p of part.parts ?? []) {
    const t = extractText(p);
    if (t) return t;
  }
  return "";
}

/** Pull the bare address out of `"Name" <a@b.com>`. */
export function emailAddress(header: string) {
  return (header.match(/<([^>]+)>/)?.[1] ?? header).trim().toLowerCase();
}
