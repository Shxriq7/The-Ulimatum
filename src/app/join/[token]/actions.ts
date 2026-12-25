"use server";
import { redirect } from "next/navigation";
import { supabaseAdmin } from "@/server/auth/admin";
import { supabaseServer } from "@/server/auth/supabase-server";
import { acceptAccessLink } from "@/server/modules/access-links";

export type JoinState = { error?: string };

export async function join(_: JoinState, form: FormData): Promise<JoinState> {
  const password = String(form.get("password") ?? "");
  let result;
  try {
    result = await acceptAccessLink(String(form.get("token") ?? ""), { email: String(form.get("email") ?? ""), password }, supabaseAdmin());
  } catch (e) {
    console.error("[join]", e);
    return { error: "Something went wrong on our side. Try again in a minute." };
  }
  if ("error" in result) return result;
  const { error } = await (await supabaseServer()).auth.signInWithPassword({ email: result.email, password });
  // The login exists either way. If this one call failed, they can just sign in.
  redirect(error ? "/login" : "/portal");
}
