import { cn } from "@/lib/utils";

/** Full-height page wrapper for screens without a console shell (landing, login, onboarding, portal). */
export function Brand({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex min-h-dvh flex-col", className)} {...props} />;
}

/** The mark: a U holding one point. Many go out, one yes lands. The U takes the text colour. */
export function Mark({ className, point = "var(--yes)" }: { className?: string; point?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-6 shrink-0", className)} aria-hidden>
      <path d="M6 6H21V34a11 11 0 0 0 22 0V6H58V34a26 26 0 0 1-52 0Z" fill="currentColor" />
      <circle cx="32" cy="14" r="8" fill={point} />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("display inline-flex items-center gap-2.5 text-lg font-bold leading-none", className)}>
      <Mark />
      The Ultimatum
    </span>
  );
}
