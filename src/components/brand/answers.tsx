import { cn } from "@/lib/utils";

const ROWS = [
  ["Not now", "No", "Out of office", "No reply", "Wrong person", "No", "Maybe later"],
  ["No reply", "Wrong person", "No", "Not interested", "No reply", "Not now", "No"],
  ["No", "No reply", "Maybe later", "No", "Not this quarter", "No reply", "Out of office"],
  ["Out of office", "Not now", "No reply", "YES", "No", "No reply", "Not interested"],
  ["Not interested", "No", "Wrong person", "No reply", "Not now", "No", "No reply"],
  ["No", "Maybe later", "No reply", "Out of office", "No", "Not this quarter", "No"],
  ["No reply", "Not now", "No", "Not interested", "No reply", "Maybe later", "No"],
];

/**
 * The brand picture: every answer outreach gets, with one yes lit.
 * Fills its (relative, overflow-hidden) parent and stays centred on the yes at any size.
 */
export function Answers({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label="A wall of answers such as no, not now and out of office. One is lit up: Yes, let's talk."
      className={cn("@container absolute inset-0 flex flex-col items-center justify-center gap-[0.35em] overflow-hidden bg-primary select-none", className)}
    >
      {ROWS.map((row, i) => (
        <div key={i} aria-hidden className="display flex items-center gap-[0.7em] whitespace-nowrap text-[clamp(1.6rem,8cqw,4.25rem)] font-bold leading-[1.15] text-white/20">
          {row.map((word, j) =>
            word === "YES" ? (
              <span key={j} className="rounded-full bg-yes px-[0.6em] py-[0.12em] text-foreground">Yes, let&apos;s talk</span>
            ) : (
              <span key={j}>{word}</span>
            ),
          )}
        </div>
      ))}
    </div>
  );
}
