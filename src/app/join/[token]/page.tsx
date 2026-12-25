import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AuthFrame } from "@/components/auth-frame";
import { Button } from "@/components/ui/button";
import { readAccessLink } from "@/server/modules/access-links";
import { JoinForm } from "./join-form";

// Shown in WhatsApp's link preview, so it says nothing about who was invited.
export const metadata: Metadata = {
  title: "Your invitation",
  description: "Open this link to set up your account.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function JoinPage({ params }: PageProps<"/join/[token]">) {
  return (
    <AuthFrame>
      <Suspense fallback={<p className="text-base text-muted-foreground">Opening your link…</p>}>
        <Join params={params} />
      </Suspense>
    </AuthFrame>
  );
}

async function Join({ params }: Pick<PageProps<"/join/[token]">, "params">) {
  await connection();
  const { token } = await params;
  const link = await readAccessLink(token);
  if (!link)
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-3xl font-bold tracking-tight">This link no longer works</h1>
        <p className="text-base text-muted-foreground">It was already used, cancelled, or is more than 7 days old. If you&apos;ve set your password, sign in. If not, ask for a new link.</p>
        <Button asChild className="h-12 text-base"><Link href="/login">Sign in</Link></Button>
      </div>
    );
  return <JoinForm token={token} clientName={link.clientName} email={link.email} />;
}
