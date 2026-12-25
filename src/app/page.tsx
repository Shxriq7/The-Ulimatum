import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-6">
      <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">The Ultimatum</p>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Qualified B2B opportunities. Not contact lists.</h1>
      <p className="text-lg text-muted-foreground">Researched outreach, disciplined follow-up, and every reply handled in minutes, not days.</p>
      <div className="flex gap-3">
        <Button asChild><Link href="/login">Sign in</Link></Button>
        <Button asChild variant="outline"><Link href="/setup">System status</Link></Button>
      </div>
    </main>
  );
}
