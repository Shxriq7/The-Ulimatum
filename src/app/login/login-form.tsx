"use client";
import { useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestMagicLink, type LoginState } from "./actions";

/** Passwordless magic link. Nothing to leak, nothing to reset. */
export function LoginForm() {
  const params = useSearchParams();
  const [state, action, pending] = useActionState<LoginState, FormData>(requestMagicLink, { status: "idle" });
  const urlError = params.get("error");

  if (state.status === "sent")
    return <p className="text-sm text-muted-foreground">If that email has access, a sign-in link is on its way. Check your inbox (and spam).</p>;

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={params.get("next") ?? ""} />
      <Input name="email" type="email" required placeholder="you@company.com" autoComplete="email" />
      <Button type="submit" disabled={pending}>{pending ? "Sending…" : "Email me a sign-in link"}</Button>
      {state.status === "error" && <p className="text-sm text-destructive">{state.message}</p>}
      {urlError && <p className="text-sm text-destructive">{urlError === "no_access" ? "This account has no access yet. Ask your account manager for an invite." : urlError}</p>}
    </form>
  );
}
