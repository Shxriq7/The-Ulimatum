import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Green is reserved: it only ever means a real person said yes. Everything else uses the other tones. */
const TONES = {
  yes: "bg-yes text-foreground",
  going: "bg-secondary text-secondary-foreground",
  wait: "bg-warn-soft text-warn-ink",
  stop: "bg-bad-soft text-destructive",
};

const TONE: Record<string, keyof typeof TONES> = {
  interested: "yes", qualified: "yes", meeting_booked: "yes", proposal: "yes", won: "yes",
  active: "going", approved: "going", sent: "going", contacted: "going", drafted: "going", respondent: "going",
  question: "wait", not_now: "wait", paused: "wait", warming: "wait", unclassified: "wait", "dry run": "wait", simulated: "wait",
  unsubscribe: "stop", unsubscribed: "stop", bounce: "stop", bounced: "stop", uncertain: "stop", error: "stop", failed: "stop",
};

export function StageBadge({ value, className }: { value: string | null | undefined; className?: string }) {
  if (!value) return null;
  return <Badge className={cn(TONE[value] && TONES[TONE[value]], className)}>{value.replaceAll("_", " ")}</Badge>;
}
