"use client";
import { Button } from "@/components/ui/button";

export default function PortalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-4 px-5 py-16">
      <h1 className="text-3xl font-bold tracking-tight">This page didn&apos;t load</h1>
      <p className="text-base text-muted-foreground">Your saved answers and opportunities are safe. Try again, and if it keeps happening, tell the person you work with.</p>
      <Button onClick={reset} className="h-12 self-start px-6 text-base">Try again</Button>
    </main>
  );
}
