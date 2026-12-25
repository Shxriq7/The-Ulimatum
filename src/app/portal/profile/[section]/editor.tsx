"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Button } from "@/components/ui/button";
import { STEPS, missingAnswers, type Profile, type StepId } from "@/lib/profile";
import { saveSection } from "../../actions";
import { StepFields } from "../../fields";
import { useAnswers } from "../../use-answers";

/** Edit one group of answers. Saves only when asked, since this may already be live. */
export function SectionEditor({ stepId, initial }: { stepId: StepId; initial: Profile }) {
  const a = useAnswers(initial, { autosave: false });
  const [busy, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const step = STEPS.find((s) => s.id === stepId)!;

  const save = () => start(async () => {
    setFailed(false);
    const now = a.latest.current;
    const missing = missingAnswers(now, stepId);
    if (Object.keys(missing).length) return a.setErrors(missing);
    try {
      const errs = await saveSection(Object.fromEntries(step.fields.map((f) => [f, now[f]])));
      if (errs) a.setErrors(errs);
    } catch (e) {
      unstable_rethrow(e); // the redirect after a successful save
      setFailed(true);
    }
  });

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <StepFields step={stepId} values={a.values} errors={a.errors} set={a.set} commit={a.commit} />
      {failed && <p role="alert" className="text-base text-destructive">Not saved. Check your connection and try again.</p>}
      <div className="flex gap-3">
        <Button type="button" onClick={save} disabled={busy} className="h-12 px-7 text-base">{busy ? "Saving…" : "Save changes"}</Button>
        <Button asChild variant="outline" className="h-12 border-input px-6 text-base"><Link href="/portal/profile">Cancel</Link></Button>
      </div>
    </div>
  );
}
