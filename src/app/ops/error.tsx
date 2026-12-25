"use client";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function OpsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-3 py-10">
      <h1 className="text-3xl font-extrabold">Something isn&apos;t set up yet</h1>
      <p className="text-sm text-muted-foreground">{error.message || "An error occurred."}</p>
      <div className="flex gap-2">
        <Button onClick={reset} variant="outline">Try again</Button>
        <Button asChild><Link href="/setup">Check system status</Link></Button>
      </div>
    </div>
  );
}
