"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { supabaseServer } from "@/server/auth/supabase-server";
import { canSignIn, homeFor } from "@/server/auth/bootstrap";
import { safePath } from "@/lib/safe-path";
import { config } from "@/lib/env";

export type LoginState = { status: "idle" | "sent" | "error"; message?: string };

const readEmail = (form: FormData) => z.email().safeParse(String(form.get("email") ?? "").trim().toLowerCase());

/** One form, two buttons: password (default), or "Email me a link". */
export async function signIn(prev: LoginState, form: FormData): Promise<LoginState> {
  return form.get("method") === "link" ? requestMagicLink(prev, form) : signInWithPassword(form);
}

async function signInWithPassword(form: FormData): Promise<LoginState> {
  const email = readEmail(form);
  const password = String(form.get("password") ?? "");
  if (!email.success) return { status: "error", message: "Enter a valid email." };
  if (!password) return { status: "error", message: "Enter your password." };
  let home: string;
  try {
    const { data, error } = await (await supabaseServer()).auth.signInWithPassword({ email: email.data, password });
    if (error || !data.user) {
      if (error?.status === 429) return { status: "error", message: "Too many tries. Wait a few minutes, then try again." };
      return { status: "error", message: "That email and password don't match. If you forgot it, ask the person who invited you for a new link." };
    }
    // Not onSignedIn(): a password doesn't prove who owns the email, so it must never turn pending invites into access.
    home = await homeFor(data.user.id);
  } catch (err) {
    console.error("[login]", err);
    return { status: "error", message: "Sign-in isn't available right now. Try again in a minute." };
  }
  redirect(home.startsWith("/login") ? home : (safePath(String(form.get("next") ?? "")) ?? home));
}

async function requestMagicLink(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = readEmail(form);
  if (!parsed.success) return { status: "error", message: "Enter a valid email." };
  const email = parsed.data;
  try {
    // Same answer whether or not the email is allowed, so the form can't be used to probe who has access.
    if (await canSignIn(email)) {
      const supabase = await supabaseServer();
      const next = safePath(String(form.get("next") ?? ""));
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: `${config.appUrl()}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ""}`,
        },
      });
      if (error) return { status: "error", message: error.status === 429 ? "Too many sign-in emails. Wait a few minutes, then try again." : error.message };
    }
    return { status: "sent" };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : "Sign-in is not available yet." };
  }
}
