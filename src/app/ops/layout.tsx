import Link from "next/link";

const NAV = [
  { href: "/ops", label: "Dashboard" },
  { href: "/ops/inbox", label: "Inbox" },
  { href: "/ops/clients", label: "Clients" },
  { href: "/ops/settings", label: "Settings" },
];

export default function OpsLayout({ children }: LayoutProps<"/ops">) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-background/95 px-6 py-3 backdrop-blur">
        <Link href="/ops" className="font-semibold">The Ultimatum</Link>
        <nav className="flex gap-5 text-sm text-muted-foreground">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="hover:text-foreground">{n.label}</Link>
          ))}
          <Link href="/setup" className="hover:text-foreground">Status</Link>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 p-6">{children}</main>
    </div>
  );
}
