"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireClientUser } from "@/server/auth/session";
import { supabaseServer } from "@/server/auth/supabase-server";
import { completeOnboarding, saveProfile } from "@/server/modules/profile";
import { addDevice, removeDevice, sendWelcome, type DeviceInput } from "@/server/modules/notifications";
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

/** Remember this phone or browser. `welcome` sends one notification so the person sees that it works. Returns false if it didn't. */
export async function saveDevice(device: DeviceInput, welcome: boolean): Promise<boolean> {
  const { workspaceId, clientId, user } = await requireClientUser();
  const scope = { workspaceId, clientId, userId: user.id };
  const id = await addDevice(scope, device);
  return welcome ? sendWelcome(scope, id) : true;
}

export async function forgetDevice(endpoint: string) {
  const { workspaceId, clientId, user } = await requireClientUser();
  await removeDevice({ workspaceId, clientId, userId: user.id }, String(endpoint));
}

export async function signOut() {
  await (await supabaseServer()).auth.signOut();
  redirect("/login");
}
