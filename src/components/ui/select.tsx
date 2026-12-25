import * as React from "react";
import { cn } from "@/lib/utils";

export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn("h-11 w-full min-w-0 rounded-lg border border-input/70 bg-background px-2.5 text-base font-normal capitalize sm:h-10 sm:text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30", className)} {...props} />;
}
