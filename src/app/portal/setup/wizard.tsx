"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow, useSearchParams } from "next/navigation";
import { ArrowLeft, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/brand/brand";
import { STEPS, missingAnswers, type Profile } from "@/lib/profile";
import { finishSetup, signOut } from "../actions";
import { StepFields } from "../fields";
import { ProfileSummary } from "../profile-summary";
import { useAnswers, type SaveStatus } from "../use-answers";

const REVIEW = STEPS.length;
const STATUS: Record<SaveStatus, string> = {
  idle: "Saves as you go",
  saving: "Saving…",
  saved: "Saved",
  invalid: "One answer needs fixing",
  offline: "Not saved. Check your connection.",
};

export function SetupWizard({ initial, resumeAt }: { initial: Profile; resumeAt: number }) {
  const params = useSearchParams();
  const a = useAnswers(initial, { autosave: true });
  const [reached, setReached] = useState(resumeAt);
  const [busy, start] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);

  // The step lives in the URL so the phone's back button goes back one question, not out of setup.
  const asked = params.get("step");
  const i = asked === null ? resumeAt : Math.max(0, Math.min(Number(asked) || 0, reached));
  const step = STEPS[i];

  const go = (n: number) => {
    setReached((r) => Math.max(r, n));
    window.history.pushState(null, "", `?step=${n}`);
  };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [i]);

  const next = () => start(async () => {
    const missing = missingAnswers(a.latest.current, step.id);
    if (Object.keys(missing).length) { await a.flush(); return a.setErrors((e) => ({ ...e, ...missing })); }
    const errs = await a.flush({ step: i + 1 });
    if (errs && !Object.keys(errs).length) go(i + 1);
  });
  const finish = () => start(async () => {
    const errs = await a.flush();
    if (!errs || Object.keys(errs).length) return;
    try {
      const missing = await finishSetup();
      if (missing && Object.keys(missing).length) {
        a.setErrors(missing);
        go(STEPS.findIndex((s) => s.fields.some((f) => missing[f])));
      }
    } catch (e) {
      unstable_rethrow(e); // the redirect to the portal once setup is done
      a.setStatus("offline");
    }
  });

  return (
    <div className="flex flex-1 flex-col lg:grid lg:grid-cols-[320px_minmax(0,1fr)]">
      {/* Progress: a rail on desktop, a bar on phones */}
      <aside className="flex flex-col gap-4 bg-primary px-5 pb-4 pt-4 text-white lg:sticky lg:top-0 lg:h-dvh lg:gap-10 lg:p-10">
        <div className="flex items-center justify-between"><Wordmark />
          <form action={signOut} className="lg:hidden"><button className="min-h-11 text-sm text-white/85 underline-offset-4 hover:underline">Sign out</button></form>
        </div>
        <div className="flex flex-col gap-2 lg:hidden">
          <div className="flex justify-between gap-3 text-sm">
            <span className="font-semibold">{step ? `Step ${i + 1} of ${STEPS.length}: ${step.label}` : "Last look"}</span>
          </div>
          <div className="grid grid-cols-6 gap-1" aria-hidden>{STEPS.map((s, n) => <span key={s.id} className={cn("h-1.5 rounded-full", n <= i ? "bg-white" : "bg-white/30")} />)}</div>
        </div>
        <nav aria-label="Setup steps" className="hidden lg:block">
          <ol className="flex flex-col gap-1">
            {[...STEPS.map((s) => s.label), "Last look"].map((label, n) => {
              const done = n < reached && n !== i;
              return (
                <li key={label}>
                  <button
                    type="button" disabled={n > reached} aria-current={n === i ? "step" : undefined} onClick={() => { a.commit(); go(n); }}
                    className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-base font-medium outline-none focus-visible:ring-2 focus-visible:ring-white", n === i ? "bg-white text-deep" : "text-white enabled:hover:bg-white/10 disabled:text-white/60")}
                  >
                    <span className="grid size-5 place-items-center">{done ? <Check className="size-4" strokeWidth={3} /> : <span className={cn("size-2 rounded-full", n === i ? "bg-primary" : "bg-white/50")} />}</span>
                    {label}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <form action={signOut} className="mt-auto hidden lg:block"><button className="text-sm text-white/85 underline-offset-4 hover:underline">Sign out, your answers are kept</button></form>
      </aside>

      <main className="flex flex-1 flex-col">
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-5 py-8 lg:py-14">
          <div className="flex flex-col gap-2">
            <h1 ref={heading} tabIndex={-1} className="text-3xl font-bold leading-tight tracking-tight text-balance outline-none lg:text-4xl">{step ? step.title : "Does this look right?"}</h1>
            <p className="text-base text-muted-foreground lg:text-lg">{step ? step.intro : "We write your emails from this. You can change any of it later."}</p>
          </div>
          {step ? <StepFields key={step.id} step={step.id} values={a.values} errors={a.errors} set={a.set} commit={a.commit} /> : <ProfileSummary profile={a.values} onEdit={go} />}
        </div>
        <div className="sticky bottom-0 border-t bg-background pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex w-full max-w-2xl items-center gap-3 px-5 py-3">
            {i > 0 && <Button type="button" variant="outline" aria-label="Back" onClick={() => { a.commit(); go(i - 1); }} className="size-12 border-input p-0"><ArrowLeft className="size-5" /></Button>}
            <p role="status" className={cn("min-w-0 flex-1 text-sm", a.status === "offline" || a.status === "invalid" ? "text-destructive" : "text-muted-foreground")}>{STATUS[a.status]}</p>
            <Button type="button" onClick={i === REVIEW ? finish : next} disabled={busy} className="h-12 px-7 text-base">{busy ? "Saving…" : i === REVIEW ? "Finish setup" : "Continue"}</Button>
          </div>
        </div>
      </main>
    </div>
  );
}
