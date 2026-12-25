import "server-only";

/**
 * Free research: read the prospect's own website (home + one about/services page) as plain text.
 * Replaces paid web search ($10 per 1,000 searches). Short timeouts, size limits, public hostnames only.
 */
const MAX_BYTES = 600_000;
const MAX_CHARS = 6_000;

export function safeHost(domain: string): string | null {
  const host = domain.trim().toLowerCase().replace(/^https?:\/\//, "").split(/[/?#:]/)[0];
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host)) return null; // no IPs, no localhost, no ports
  return host;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|h[1-6]|li|section|article|header|footer|tr)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

async function get(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(6000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; research-bot/1.0)", accept: "text/html" },
    });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("text/html")) return null;
    const buf = await res.arrayBuffer();
    return new TextDecoder().decode(buf.slice(0, MAX_BYTES));
  } catch {
    return null;
  }
}

export async function fetchSiteText(domain?: string | null): Promise<{ url: string; text: string }[]> {
  const host = domain ? safeHost(domain) : null;
  if (!host) return [];
  const home = await get(`https://${host}/`);
  if (!home) return [];
  const pages = [{ url: `https://${host}/`, text: htmlToText(home) }];
  // Follow one internal "about"/"services" link if there is one.
  const link = home.match(/href=["']([^"']*(?:about|who-we-are|company|services|what-we-do)[^"']*)["']/i)?.[1];
  if (link) {
    try {
      const u = new URL(link, `https://${host}/`);
      if (u.protocol === "https:" && u.hostname.replace(/^www\./, "") === host.replace(/^www\./, "")) {
        const html = await get(u.toString());
        if (html) pages.push({ url: u.toString(), text: htmlToText(html) });
      }
    } catch {
      /* ignore bad links */
    }
  }
  let budget = MAX_CHARS;
  return pages
    .map((p) => {
      const text = p.text.slice(0, Math.max(0, budget));
      budget -= text.length;
      return { url: p.url, text };
    })
    .filter((p) => p.text);
}
