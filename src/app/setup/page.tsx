import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { sql } from "drizzle-orm";
import { serviceStatus, config } from "@/lib/env";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { db } from "@/server/db";
import { Wordmark } from "@/components/brand/brand";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Setup" };

export default function SetupPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-6 py-12">
      <div>
        <Link href="/" className="mb-8 inline-flex text-primary"><Wordmark /></Link>
        <h1 className="text-4xl font-extrabold">System status</h1>
        <p className="text-muted-foreground">What&apos;s connected, and what&apos;s still missing. No secret values are shown here.</p>
      </div>
      <Suspense fallback={<p className="text-muted-foreground">Checking…</p>}>
        <Status />
      </Suspense>
    </main>
  );
}

async function dbState(): Promise<{ ok: boolean; detail: string }> {
  try {
    const rows = await db().execute(sql`select to_regclass('public.workspaces') is not null as ready`);
    const ready = (rows as unknown as { ready: boolean }[])[0]?.ready;
    return ready ? { ok: true, detail: "Connected, schema migrated." } : { ok: false, detail: "Connected, but migrations haven't run. Redeploy to apply them." };
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message.split("\n")[0] : "Not reachable" };
  }
}

async function Status() {
  await connection();
  const services = serviceStatus();
  const dbs = services.find((s) => s.name === "Database")?.ok ? await dbState() : null;
  const requiredMissing = services.filter((s) => s.required && !s.ok).length + (dbs && !dbs.ok ? 1 : 0);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{requiredMissing === 0 ? "Ready" : `${requiredMissing} required item${requiredMissing === 1 ? "" : "s"} left`}</CardTitle>
          <CardDescription>App URL: {config.appUrl()}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col divide-y">
          {services.map((s) => (
            <div key={s.name} className="flex items-start gap-3 py-2.5">
              <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2", s.ok ? "border-primary bg-primary text-white" : s.required ? "border-destructive" : "border-input")}>
                {s.ok && <Check className="size-3" strokeWidth={4} aria-hidden />}
                <span className="sr-only">{s.ok ? "Connected" : "Not connected"}</span>
              </span>
              <div className="flex-1">
                <p className="text-sm font-medium">{s.name}{!s.required && <span className="ml-1 text-xs font-normal text-muted-foreground">(optional for now)</span>}</p>
                <p className="text-xs text-muted-foreground">{s.name === "Database" && dbs ? dbs.detail : s.detail}</p>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      <div className="flex gap-3">
        <Button asChild><Link href="/login">Sign in</Link></Button>
        <Button asChild variant="outline"><a href="https://github.com/Shxriq7/The-Ulimatum/blob/main/docs/SETUP.md" target="_blank" rel="noreferrer">Setup guide</a></Button>
      </div>
    </>
  );
}
