import * as React from "react";
import { cn } from "@/lib/utils";

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("flex flex-col gap-1.5 text-sm font-semibold", className)} {...props} />;
}

export function Hint({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("text-xs font-normal text-muted-foreground", className)} {...props} />;
}
