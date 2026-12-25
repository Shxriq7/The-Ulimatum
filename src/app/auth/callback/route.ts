import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/server/auth/supabase-server";
import { onSignedIn, homeFor } from "@/server/auth/bootstrap";

/** Magic-link return URL: exchange the code, provision access, route to the right home. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const to = (path: string) => NextResponse.redirect(new URL(path, req.url));
  // Supabase sends expired or used links back here with an error and no code.
  if (!code) return to("/login?error=expired");

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    console.error("[auth] code exchange failed", error?.code, error?.message);
    // The code verifier lives in a cookie of the browser that asked for the link.
    return to(`/login?error=${/verifier/i.test(`${error?.name} ${error?.code} ${error?.message}`) ? "other_browser" : "expired"}`);
  }

  await onSignedIn(data.user);
  const home = await homeFor(data.user.id);
  return to(home.startsWith("/login") ? home : (safePath(req.nextUrl.searchParams.get("next"), req.url) ?? home));
}

/** Only paths on this site: "//evil.com" and "/\evil.com" both resolve elsewhere. */
function safePath(next: string | null, base: string): string | null {
  if (!next?.startsWith("/")) return null;
  const u = new URL(next, base);
  return u.origin === new URL(base).origin ? u.pathname + u.search : null;
}
