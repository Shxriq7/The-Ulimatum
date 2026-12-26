import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { safePath } from "@/lib/safe-path";

/**
 * Runs before every matched request: refreshes the Supabase session cookie and
 * bounces signed-out users away from /ops and /portal, and signed-in ones past /login. Real authorization
 * (workspace / client membership) happens server-side in src/server/auth/session.ts.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return response; // not configured yet (e.g. first local run)

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        toSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        toSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isProtected = path.startsWith("/ops") || path.startsWith("/portal");

  if (!data.user && isProtected) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.searchParams.set("next", path);
    return NextResponse.redirect(login);
  }
  // Already signed in: skip the form. Not when it carries an error (no access), or this would loop.
  if (data.user && path === "/login" && request.method === "GET" && !request.nextUrl.searchParams.has("error")) {
    const home = NextResponse.redirect(new URL(safePath(request.nextUrl.searchParams.get("next")) ?? "/portal", request.url));
    response.cookies.getAll().forEach((c) => home.cookies.set(c)); // keep a session that was just refreshed
    return home;
  }
  return response;
}

export const config = {
  matcher: ["/ops/:path*", "/portal/:path*", "/login", "/auth/:path*"],
};
