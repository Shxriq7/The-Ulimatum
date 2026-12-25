import { cn } from "@/lib/utils";
import { brandFont } from "./font";

/** Wraps client-facing pages in the client theme (see `.brand` in globals.css). */
export function Brand({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn(brandFont.variable, "brand flex min-h-dvh flex-col", className)} {...props} />;
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-base font-bold tracking-tight", className)}>
      <svg viewBox="0 0 28 20" className="h-4 w-auto" aria-hidden>
        <rect width="28" height="20" rx="3" fill="currentColor" />
        <path d="M2 3l12 9 12-9" fill="none" stroke="var(--stamp)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      The Ultimatum
    </span>
  );
}

/** The login picture: a reply worth opening. Crops to a strip on phones and a tall panel on desktop. */
export function LetterArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 600 760" preserveAspectRatio="xMidYMid slice" className={className} role="img" aria-label="An envelope with a reply inside that says: Tuesday works. Call me at 11?">
      <rect x="-600" width="1800" height="760" fill="#2436c7" />
      <path d="M-600 610 L1200 470 V760 H-600Z" fill="#1d2caa" />
      <g transform="rotate(-7 300 400)">
        <path d="M66 372 L300 214 L534 372 V400 H66Z" fill="#8fa0f5" />
        <g>
          <rect x="108" y="236" width="384" height="330" rx="6" fill="#ffffff" />
          <path d="M108 420 H492 V566 H108Z" fill="#e4e9ff" />
          <text x="140" y="304" fill="#11132b" fontSize="35" fontWeight="700" fontFamily="var(--font-brand), sans-serif">Tuesday works.</text>
          <text x="140" y="348" fill="#11132b" fontSize="35" fontWeight="700" fontFamily="var(--font-brand), sans-serif">Call me at 11?</text>
          <rect x="140" y="374" width="150" height="9" rx="4.5" fill="#c3ccf7" />
          <g transform="rotate(9 440 372)">
            <circle cx="440" cy="378" r="31" fill="#ff5a36" />
            <path d="M426 379l10 10 19-21" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
        <path d="M66 372 L300 520 L534 372 V650 a12 12 0 0 1-12 12 H78 a12 12 0 0 1-12-12Z" fill="#c3ccf7" />
        <path d="M70 657 L270 501 L300 520 L330 501 L530 657 a12 12 0 0 1-8 5 H78 a12 12 0 0 1-8-5Z" fill="#dbe1ff" />
      </g>
    </svg>
  );
}
