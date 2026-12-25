import * as React from "react";
import { cn } from "@/lib/utils";

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn("min-h-24 w-full min-w-0 rounded-lg border border-input/70 bg-background px-3 py-2.5 text-base font-normal placeholder:text-muted-foreground/80 disabled:bg-muted sm:text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30", className)}
      {...props}
    />
  );
}
