/** Only paths on this site: "//evil.com" and "/\evil.com" both resolve elsewhere. */
export function safePath(next: string | null | undefined): string | null {
  if (!next?.startsWith("/")) return null;
  const base = "http://site.invalid";
  try {
    const u = new URL(next, base);
    return u.origin === base ? u.pathname + u.search : null;
  } catch {
    return null;
  }
}
