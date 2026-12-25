import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireClientUser } from "@/server/auth/session";
import { getProfile } from "@/server/modules/profile";
import { STEPS } from "@/lib/profile";
import { PortalShell } from "../../shell";
import { SectionEditor } from "./editor";

export const metadata: Metadata = { title: "Edit your details" };

export default async function EditSectionPage({ params }: PageProps<"/portal/profile/[section]">) {
  const { workspaceId, clientId } = await requireClientUser();
  const { section } = await params;
  const step = STEPS.find((s) => s.id === section);
  if (!step) notFound();
  const { profile } = await getProfile({ workspaceId, clientId });
  return (
    <PortalShell active="details" hero={<h1 className="text-3xl font-bold tracking-tight lg:text-4xl">{step.title}</h1>}>
      <SectionEditor stepId={step.id} initial={profile} />
    </PortalShell>
  );
}
