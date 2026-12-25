/** Minimal RFC 2822 builder for plain-text + HTML emails, with optional threading headers. */
export type OutgoingEmail = {
  from: string;
  fromName?: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string; // RFC Message-ID of the message we're following up on
  references?: string;
  headers?: Record<string, string>;
};

function encodeHeader(value: string) {
  // RFC 2047 encode non-ASCII (names, Arabic subjects, emojis)
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

export function buildMime(m: OutgoingEmail): string {
  const boundary = `b_${Math.random().toString(36).slice(2)}`;
  const from = m.fromName ? `${encodeHeader(m.fromName)} <${m.from}>` : m.from;
  const lines = [
    `From: ${from}`,
    `To: ${m.to}`,
    `Subject: ${encodeHeader(m.subject)}`,
    "MIME-Version: 1.0",
    ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`, `References: ${m.references ?? m.inReplyTo}`] : []),
    ...Object.entries(m.headers ?? {}).map(([k, v]) => `${k}: ${v}`),
  ];
  if (!m.html) {
    lines.push('Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", b64(m.text));
  } else {
    lines.push(
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      b64(m.text),
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      b64(m.html),
      `--${boundary}--`,
    );
  }
  return lines.join("\r\n");
}

function b64(s: string) {
  return Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
}

export function toGmailRaw(mime: string) {
  return Buffer.from(mime, "utf8").toString("base64url");
}
