"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SubmitButton } from "@/components/action-form";
import { createAccessLinkAction, type LinkState } from "../../actions";

/** Creates a link and shows it once, ready to copy or open in WhatsApp. */
export function AccessLinkForm({ clientId, userId, clientName, label, primary }: { clientId: string; userId?: string; clientName: string; label: string; primary?: boolean }) {
  const [state, action] = useActionState<LinkState, FormData>(createAccessLinkAction, {});
  const [copied, setCopied] = useState<string>();
  const text = userId
    ? `Here's your link to choose a new password: ${state.url}`
    : `Here's your private link to set up outreach for ${clientName}. Choose a password, then answer a few questions about your business: ${state.url}`;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <form action={action}>
        <input type="hidden" name="clientId" value={clientId} />
        {userId && <input type="hidden" name="userId" value={userId} />}
        <SubmitButton size="sm" variant={primary ? "default" : "secondary"}>{label}</SubmitButton>
      </form>
      {state.message && <p role="alert" className="text-destructive">{state.message}</p>}
      {state.url && (
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <Input readOnly aria-label="Link" value={state.url} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" type="button" onClick={async () => { await navigator.clipboard.writeText(state.url!); setCopied(state.url); }}>{copied === state.url ? "Copied" : "Copy link"}</Button>
            <Button asChild size="sm" variant="outline"><a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Send on WhatsApp</a></Button>
          </div>
          <p className="text-xs text-muted-foreground">Works once, for 7 days. Copy it now: it isn&apos;t shown again. Anyone who has it can use it, so send it only to them.</p>
        </div>
      )}
    </div>
  );
}
