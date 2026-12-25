"use client";
import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestMagicLink, type LoginState } from "./actions";

/** Known codes only: whatever else is in the URL is never shown on the page. */
const URL_ERRORS: Record<string, string> = {
  no_access: "This account has no access yet. Ask the person you work with for an invite.",
  expired: "That link has expired or was already used. Request a new one below.",
  other_browser: "Open the link in the same browser you asked for it from. Request a new one here and try again.",
};

/** Passwordless magic link. Nothing to leak, nothing to reset. */
export function LoginForm() {
  const params = useSearchParams();
  const [state, action, pending] = useActionState<LoginState, FormData>(requestMagicLink, { status: "idle" });
  const [email, setEmail] = useState("");
  const [again, setAgain] = useState<LoginState | null>(null);
  const urlError = params.get("error");

  if (state.status === "sent" && again !== state)
    return (
      <div className="flex flex-col gap-4" role="status">
        <h1 className="text-3xl font-bold tracking-tight">Check your inbox</h1>
        <p className="text-base text-muted-foreground">
          If <span className="font-semibold break-words text-foreground">{email}</span> has been invited, a <span className="whitespace-nowrap">sign-in</span> link is on its way. Look in spam too.
        </p>
        <p className="text-base text-muted-foreground">Open the link in this same browser.</p>
        <Button type="button" variant="outline" className="h-12 text-base" onClick={() => setAgain(state)}>Use a different email</Button>
      </div>
    );

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">Sign in</h1>
        <p className="text-base text-muted-foreground">We&apos;ll email you a link. There&apos;s no password to remember.</p>
      </div>
      {urlError && state.status === "idle" && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{URL_ERRORS[urlError] ?? "Sign-in didn't work. Request a new link below."}</p>
      )}
      <input type="hidden" name="next" value={params.get("next") ?? ""} />
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Email
        <Input
          name="email" type="email" required autoComplete="email" inputMode="email" placeholder="you@company.com"
          value={email} onChange={(e) => setEmail(e.target.value)} className="h-12 border-input text-base font-normal"
        />
      </label>
      {state.status === "error" && <p role="alert" className="text-sm text-destructive">{state.message}</p>}
      <Button type="submit" disabled={pending} className="h-12 text-base">{pending ? "Sending…" : "Email me a link"}</Button>
      <p className="text-sm text-muted-foreground">Access is by invitation only.</p>
    </form>
  );
}
