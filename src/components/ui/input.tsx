import * as React from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn("h-11 w-full min-w-0 rounded-lg border border-input/70 bg-background px-3 text-base font-normal placeholder:text-muted-foreground/80 disabled:bg-muted file:mr-3 file:h-full file:border-0 file:bg-transparent file:text-sm file:font-semibold sm:h-10 sm:text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30", className)}
      {...props}
    />
  );
}
