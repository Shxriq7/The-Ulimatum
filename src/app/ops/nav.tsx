"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, Inbox, LayoutDashboard, Settings } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/ops", label: "Overview", icon: LayoutDashboard },
  { href: "/ops/inbox", label: "Inbox", icon: Inbox },
  { href: "/ops/clients", label: "Clients", icon: Building2 },
  { href: "/ops/settings", label: "Settings", icon: Settings },
];

/** Reads the URL, so render it inside Suspense with <NavLinks path="" /> as the fallback. */
export function OpsNav() {
  return <NavLinks path={usePathname()} />;
}

/** A bottom tab bar on phones, a list in the side rail on desktop. */
export function NavLinks({ path }: { path: string }) {
  // Campaigns live under a client, so keep Clients lit there.
  const active = path.startsWith("/ops/campaigns") ? "/ops/clients" : NAV.findLast((n) => path === n.href || (n.href !== "/ops" && path.startsWith(n.href)))?.href;
  return (
    <nav aria-label="Console" className="grid grid-cols-4 lg:flex lg:flex-col lg:gap-1">
      {NAV.map(({ href, label, icon: Icon }) => (
        <Link
          key={href} href={href} aria-current={active === href ? "page" : undefined}
          className={cn(
            "flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-lg lg:px-3 lg:text-sm",
            active === href ? "text-white lg:bg-white lg:text-deep" : "text-white/75 hover:text-white lg:hover:bg-white/10",
          )}
        >
          <Icon className="size-5" strokeWidth={active === href ? 2.5 : 2} aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
}
