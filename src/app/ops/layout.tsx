import Link from "next/link";

export default function OpsLayout({ children }: LayoutProps<"/ops">) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between border-b px-6 py-3">
        <Link href="/ops" className="font-semibold">The Ultimatum · Ops</Link>
        <nav className="flex gap-4 text-sm text-muted-foreground">
          <Link href="/ops">Needs reply</Link>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 p-6">{children}</main>
    </div>
  );
}
