"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/password-input";
import { join, type JoinState } from "./actions";

/** `email` is set when this is a new-password link for someone who already has a login. */
export function JoinForm({ token, clientName, email: existing }: { token: string; clientName: string; email: string | null }) {
  const [state, action, pending] = useActionState<JoinState, FormData>(join, {});
  const [email, setEmail] = useState(existing ?? "");
  const [password, setPassword] = useState("");
  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight text-balance break-words">{existing ? "Choose a new password" : `Welcome, ${clientName}`}</h1>
        <p className="text-base text-muted-foreground">{existing ? "You'll use it with your email to sign in." : "Create your login, then answer a few questions about your business."}</p>
      </div>
      <input type="hidden" name="token" value={token} />
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Email
        <Input name="email" type="email" required readOnly={Boolean(existing)} autoComplete="username" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12 border-input text-base font-normal read-only:bg-muted" />
      </label>
      <PasswordInput label="Password" hint="At least 10 characters. Three random words work well." autoComplete="new-password" minLength={10} value={password} onChange={setPassword} />
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      <Button type="submit" disabled={pending} className="h-12 text-base">{pending ? "One moment…" : existing ? "Save and sign in" : "Create my login"}</Button>
    </form>
  );
}
