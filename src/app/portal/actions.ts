"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireClientUser } from "@/server/auth/session";
import { supabaseServer } from "@/server/auth/supabase-server";
import { completeOnboarding, saveProfile } from "@/server/modules/profile";
import type { FieldErrors } from "@/lib/profile";

// The client is always taken from the session. Nothing here accepts a client id.

/** Autosave while typing. `step` records how far the guided setup got. */
export async function saveAnswers(patch: Record<string, string | string[]>, step?: number): Promise<FieldErrors> {
  const { workspaceId, clientId } = await requireClientUser();
  return saveProfile({ workspaceId, clientId }, patch, step);
}

/** Save from "Your details", then go back to it. */
export async function saveSection(patch: Record<string, string | string[]>): Promise<FieldErrors> {
  const { workspaceId, clientId } = await requireClientUser();
  const errors = await saveProfile({ workspaceId, clientId }, patch);
  if (Object.keys(errors).length) return errors;
  revalidatePath("/portal", "layout");
  redirect("/portal/profile");
}

export async function finishSetup(): Promise<FieldErrors> {
  const { workspaceId, clientId, user } = await requireClientUser();
  const missing = await completeOnboarding({ workspaceId, clientId }, user.id);
  if (Object.keys(missing).length) return missing;
  revalidatePath("/portal", "layout");
  redirect("/portal");
}

export async function signOut() {
  await (await supabaseServer()).auth.signOut();
  redirect("/login");
}
