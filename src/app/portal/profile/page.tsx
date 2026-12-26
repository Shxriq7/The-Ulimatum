import type { Metadata } from "next";
import Link from "next/link";
import { requireClientUser } from "@/server/auth/session";
import { getProfile } from "@/server/modules/profile";
import { ProfileSummary } from "../profile-summary";
import { vapidPublicKey } from "@/server/modules/notifications";
import { NotifyCard } from "../notify-card";
import { InstallCard } from "../install-card";
import { PortalShell } from "../shell";

export const metadata: Metadata = { title: "Your details" };

export default async function ProfilePage() {
  const { workspaceId, clientId } = await requireClientUser();
  const { profile, completedAt } = await getProfile({ workspaceId, clientId });
  return (
    <PortalShell
      active="details"
      hero={
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight lg:text-4xl">Your details</h1>
          <p className="max-w-xl text-base text-white/85">We write your emails from this. Changes apply to emails written from now on, and the do-not-contact list applies straight away.</p>
        </div>
      }
    >
      {!completedAt && <Link href="/portal/setup" className="self-start text-base font-semibold text-primary underline underline-offset-4">Finish the guided setup</Link>}
      <ProfileSummary profile={profile} />
      <NotifyCard serverKey={vapidPublicKey()} />
      <InstallCard />
    </PortalShell>
  );
}
