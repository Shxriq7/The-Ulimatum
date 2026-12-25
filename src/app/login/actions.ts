"use server";
import { z } from "zod";
import { supabaseServer } from "@/server/auth/supabase-server";
import { canSignIn } from "@/server/auth/bootstrap";
import { config } from "@/lib/env";

export type LoginState = { status: "idle" | "sent" | "error"; message?: string };

export async function requestMagicLink(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = z.email().safeParse(String(form.get("email") ?? "").trim().toLowerCase());
  if (!parsed.success) return { status: "error", message: "Enter a valid email." };
  const email = parsed.data;
  try {
    // Same answer whether or not the email is allowed, so the form can't be used to probe who has access.
    if (await canSignIn(email)) {
      const supabase = await supabaseServer();
      const next = String(form.get("next") ?? "");
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: `${config.appUrl()}/auth/callback${next.startsWith("/") ? `?next=${encodeURIComponent(next)}` : ""}`,
        },
      });
      if (error) return { status: "error", message: error.message };
    }
    return { status: "sent" };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : "Sign-in is not available yet." };
  }
}
