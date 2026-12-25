import { Suspense } from "react";
import Link from "next/link";
import { Wordmark } from "@/components/brand/brand";
import { NavLinks, OpsNav } from "./nav";

export default function OpsLayout({ children }: LayoutProps<"/ops">) {
  return (
    <div className="flex min-h-dvh flex-col lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
      <header className="bg-primary text-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:gap-8 lg:px-4 lg:py-6">
        <Link href="/ops" className="flex min-h-14 items-center px-5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white lg:min-h-0 lg:rounded-lg lg:px-3 lg:py-1"><Wordmark /></Link>
        <div className="fixed inset-x-0 bottom-0 z-20 bg-primary pb-[env(safe-area-inset-bottom)] lg:static lg:p-0">
          <Suspense fallback={<NavLinks path="" />}><OpsNav /></Suspense>
        </div>
        <Link href="/setup" className="mt-auto hidden rounded-lg px-3 py-2 text-sm text-white/80 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-white lg:block">System status</Link>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 pb-28 pt-6 lg:px-10 lg:py-10">{children}</main>
    </div>
  );
}
