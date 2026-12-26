import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireClientUser } from "@/server/auth/session";
import { getProfile } from "@/server/modules/profile";
import { SetupWizard } from "./wizard";

export const metadata: Metadata = { title: "Set up your outreach" };

export default async function SetupPage() {
  const { workspaceId, clientId } = await requireClientUser();
  const { profile, step, completedAt } = await getProfile({ workspaceId, clientId });
  if (completedAt) redirect("/portal"); // finishing setup re-renders this page, so send them where finishing does
  return <SetupWizard initial={profile} resumeAt={step} />;
}
