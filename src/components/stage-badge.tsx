import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const COLORS: Record<string, string> = {
  interested: "border-emerald-300 bg-emerald-50 text-emerald-800",
  qualified: "border-emerald-400 bg-emerald-100 text-emerald-900",
  meeting_booked: "border-sky-300 bg-sky-50 text-sky-800",
  proposal: "border-indigo-300 bg-indigo-50 text-indigo-800",
  won: "border-green-500 bg-green-100 text-green-900",
  lost: "border-zinc-300 bg-zinc-50 text-zinc-600",
  question: "border-amber-300 bg-amber-50 text-amber-800",
  not_now: "border-amber-200 bg-amber-50 text-amber-700",
  not_interested: "border-zinc-300 text-zinc-600",
  unsubscribe: "border-red-300 bg-red-50 text-red-700",
  unsubscribed: "border-red-300 bg-red-50 text-red-700",
  bounce: "border-red-300 bg-red-50 text-red-700",
  bounced: "border-red-300 bg-red-50 text-red-700",
  active: "border-emerald-300 bg-emerald-50 text-emerald-800",
  draft: "border-zinc-300 text-zinc-700",
  approved: "border-sky-300 bg-sky-50 text-sky-800",
  sent: "border-emerald-300 bg-emerald-50 text-emerald-800",
  uncertain: "border-red-400 bg-red-50 text-red-800",
  error: "border-red-300 bg-red-50 text-red-700",
  paused: "border-amber-300 bg-amber-50 text-amber-800",
  warming: "border-amber-300 bg-amber-50 text-amber-800",
};

export function StageBadge({ value, className }: { value: string | null | undefined; className?: string }) {
  if (!value) return null;
  return <Badge className={cn(COLORS[value] ?? "", className)}>{value.replaceAll("_", " ")}</Badge>;
}
