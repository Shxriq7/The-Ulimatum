import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/server/auth/supabase-server";

/** Magic-link / OAuth return URL for Supabase Auth. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const next = req.nextUrl.searchParams.get("next") ?? "/ops";
  if (code) {
    const supabase = await supabaseServer();
    await supabase.auth.exchangeCodeForSession(code);
  }
  return NextResponse.redirect(new URL(next.startsWith("/") ? next : "/ops", req.url));
}
