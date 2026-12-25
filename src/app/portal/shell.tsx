import Link from "next/link";
import { cn } from "@/lib/utils";
import { Wordmark } from "@/components/brand/brand";
import { signOut } from "./actions";

const NAV = [
  { href: "/portal", id: "opportunities", label: "Opportunities" },
  { href: "/portal/profile", id: "details", label: "Your details" },
] as const;

/** Header band shared by the portal pages. `hero` sits on the colour field, `children` below it. */
export function PortalShell({ active, hero, children }: { active: "opportunities" | "details"; hero: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <header className="bg-primary text-white">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-5 pb-8 pt-4 lg:pb-12">
          <div className="flex flex-wrap items-center justify-between gap-x-6">
            <Wordmark />
            <form action={signOut} className="sm:order-last"><button className="min-h-11 text-sm text-white/85 underline-offset-4 hover:underline">Sign out</button></form>
            <nav aria-label="Portal" className="flex w-full gap-2 sm:ml-auto sm:w-auto">
              {NAV.map((n) => (
                <Link
                  key={n.id} href={n.href} aria-current={active === n.id ? "page" : undefined}
                  className={cn("inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-white", active === n.id ? "bg-white text-deep" : "text-white hover:bg-white/10")}
                >{n.label}</Link>
              ))}
            </nav>
          </div>
          {hero}
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-5 py-8">{children}</main>
    </>
  );
}
