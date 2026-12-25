import { Answers } from "@/components/brand/answers";
import { Brand, Wordmark } from "@/components/brand/brand";

/** The signed-out look shared by /login and /join: picture on top (phones) or on the left (desktop). */
export function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <Brand className="md:grid md:grid-cols-2">
      <div className="relative h-[30dvh] min-h-48 overflow-hidden bg-primary md:h-auto">
        <Answers className="top-14 md:top-0" />
        <Wordmark className="absolute left-5 top-5 text-white md:left-10 md:top-10" />
      </div>
      <main className="flex flex-1 flex-col px-5 py-8 md:justify-center md:px-14 lg:px-24">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </Brand>
  );
}
