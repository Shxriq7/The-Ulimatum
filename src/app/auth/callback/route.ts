import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/server/auth/supabase-server";
import { onSignedIn, homeFor } from "@/server/auth/bootstrap";

/** Magic-link return URL: exchange the code, provision access, route to the right home. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const next = req.nextUrl.searchParams.get("next");
  if (!code) return NextResponse.redirect(new URL("/login?error=Missing+sign-in+code", req.url));

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(error?.message ?? "Sign-in failed")}`, req.url));

  await onSignedIn(data.user);
  const home = await homeFor(data.user.id);
  const dest = next && next.startsWith("/") && !next.startsWith("//") && !home.startsWith("/login") ? next : home;
  return NextResponse.redirect(new URL(dest, req.url));
}
