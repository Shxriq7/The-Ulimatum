"use client";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type State = { ok?: boolean; message?: string };

/** Form bound to a server action of shape (prevState, formData) => State. Shows the result inline. */
export function ActionForm({
  action,
  children,
  className,
}: {
  action: (prev: State, form: FormData) => Promise<State>;
  children: React.ReactNode;
  className?: string;
}) {
  const [state, formAction] = useActionState(action, {});
  return (
    <form action={formAction} className={cn("flex flex-col gap-3", className)}>
      {children}
      {state.message && <p className={cn("text-sm font-medium break-words", state.ok ? "text-primary" : "text-destructive")}>{state.message}</p>}
    </form>
  );
}

export function SubmitButton({ children, variant, size, name, value, className }: {
  children: React.ReactNode;
  variant?: "default" | "secondary" | "outline" | "ghost" | "destructive";
  size?: "default" | "sm" | "lg";
  name?: string;
  value?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} name={name} value={value} disabled={pending} className={className}>
      {pending ? "Working…" : children}
    </Button>
  );
}
