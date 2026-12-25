import Link from "next/link";
import { ArrowLeft } from "lucide-react";

/** Title block shared by every console page. */
export function PageHeader({ title, description, back, actions }: {
  title: React.ReactNode;
  description?: React.ReactNode;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-col gap-1">
        {back && <Link href={back.href} className="-ml-1 inline-flex min-h-11 items-center gap-1.5 self-start px-1 text-sm font-semibold text-primary underline-offset-4 hover:underline sm:min-h-8"><ArrowLeft className="size-4" aria-hidden />{back.label}</Link>}
        <h1 className="flex flex-wrap items-center gap-3 text-3xl font-extrabold leading-tight break-words lg:text-4xl">{title}</h1>
        {description && <div className="max-w-2xl text-sm text-muted-foreground sm:text-base">{description}</div>}
      </div>
      {actions}
    </div>
  );
}

/** A figure and what it counts. */
export function Stat({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 bg-background p-4 sm:p-5">
      <p className="display text-3xl font-bold tabular-nums leading-none">{value.toLocaleString("en-GB")}</p>
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

/** Joins <Stat> cells into one ruled strip. */
export function StatStrip({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={`grid gap-px overflow-hidden rounded-xl border bg-border max-sm:[&>*:last-child:nth-child(odd)]:col-span-2 ${className ?? ""}`}>{children}</div>;
}
