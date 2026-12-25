"use client";
import { useId, useState } from "react";
import { Check, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { FieldErrors, FieldName, Profile, StepId } from "@/lib/profile";

const SUGGEST = {
  markets: ["UAE", "Saudi Arabia", "Qatar", "Kuwait", "Bahrain", "Oman"],
  industries: ["Restaurants and cafés", "Clinics", "Real estate", "Retail", "Construction", "Logistics", "Hotels", "Schools", "Law firms", "Manufacturing"],
  roles: ["Owner or founder", "CEO", "General manager", "Operations manager", "Marketing manager", "HR manager", "Finance manager", "Procurement manager"],
  companySizes: ["1 to 10 people", "11 to 50 people", "51 to 200 people", "201 to 1000 people", "Over 1000 people"],
  exclusions: ["Our competitors", "Government", "Alcohol, gambling or interest-based lending", "One-person businesses"],
  callToAction: ["A 15-minute call", "A short meeting at their office", "Just reply to the email"],
};

const TONES = [
  { name: "Straight to the point", value: "Straight to the point. Short sentences, no small talk.", sample: "Your second branch opens in March. We can have the kitchen ready by then. Worth a call?" },
  { name: "Warm and personal", value: "Warm and personal. Friendly, like writing to someone you've met once.", sample: "Congratulations on the second branch. Opening one is hard work, so I'd love to take the kitchen off your list." },
  { name: "Formal and respectful", value: "Formal and respectful. Polite, complete sentences, titles where known.", sample: "I noted that your second branch opens in March. May I share how we could support the kitchen fit-out?" },
];

export type FieldProps = {
  values: Profile;
  errors: FieldErrors;
  set: <K extends FieldName>(field: K, value: Profile[K]) => void;
  /** Called when a field loses focus, or right after a tap on a choice. */
  commit: () => void;
};

/** The questions for one step. Used by the guided setup and by "Your details". */
export function StepFields({ step, ...p }: FieldProps & { step: StepId }) {
  switch (step) {
    case "company":
      return (
        <>
          <TextField {...p} field="name" label="Company name" autoComplete="organization" />
          <TextField {...p} field="website" label="Website" optional inputMode="url" autoComplete="url" placeholder="yourcompany.com" />
          <TextField {...p} field="about" label="What does the company do, and where are you based?" optional rows={4} placeholder="We design and fit out commercial kitchens. Based in Al Quoz, Dubai, since 2016." />
        </>
      );
    case "offer":
      return (
        <>
          <TextField {...p} field="summary" label="What exactly do you want to sell?" hint="One service is better than five. Who is it for, and what do they get?" rows={5} placeholder="A complete kitchen for a new restaurant: design, equipment and installation, ready in six weeks." />
          <LinesField {...p} field="valueProps" label="Why do customers choose you?" hint="One reason per line." optional placeholder={"One team from drawing to handover\nFixed price before we start"} />
          <TextField {...p} field="callToAction" label="What should an interested person do next?" optional placeholder="A 15-minute call" suggestions={SUGGEST.callToAction} />
        </>
      );
    case "customers":
      return (
        <>
          <ChipsField {...p} field="markets" label="Where are they?" options={SUGGEST.markets} addLabel="Add a city or country" />
          <ChipsField {...p} field="industries" label="What kind of business?" options={SUGGEST.industries} addLabel="Add another kind" />
          <ChipsField {...p} field="roles" label="Who makes the decision?" options={SUGGEST.roles} addLabel="Add another role" />
          <ChipsField {...p} field="companySizes" label="How big are they?" optional options={SUGGEST.companySizes} />
          <LinesField {...p} field="qualificationCriteria" label="What makes an opportunity worth your time?" hint="One per line." optional rows={3} placeholder={"Opening a new location this year\nBudget over AED 100,000"} />
        </>
      );
    case "proof":
      return (
        <LinesField
          {...p} field="proofPoints" label="Results, customers and credentials" hint="One per line. Only what you could show someone if they asked." optional rows={8}
          placeholder={"Fitted out 40 restaurants in Dubai since 2016\nDubai Municipality approved contractor"}
        />
      );
    case "tone":
      return (
        <>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-3 text-base font-semibold">Pick the closest one</legend>
            {TONES.map((t) => {
              const on = p.values.tone === t.value;
              return (
                <button
                  key={t.name} type="button" aria-pressed={on}
                  onClick={() => { p.set("tone", t.value); p.commit(); }}
                  className={cn("flex gap-3 rounded-xl border p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "border-primary bg-secondary" : "hover:border-input")}
                >
                  <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border border-input", on && "border-primary bg-primary text-white")}>{on && <Check className="size-3.5" strokeWidth={3} />}</span>
                  <span className="flex flex-col gap-1">
                    <span className="text-base font-semibold">{t.name}</span>
                    <span className="text-sm text-muted-foreground">Example: “{t.sample}”</span>
                  </span>
                </button>
              );
            })}
          </fieldset>
          <TextField {...p} field="tone" label="Adjust it in your own words" rows={3} placeholder="Friendly but short. We say “we”, not “I”." />
          <LinesField {...p} field="avoid" label="Anything we must never say or promise?" hint="One per line." optional rows={3} placeholder={"Don't mention prices\nDon't promise a delivery date"} />
        </>
      );
    case "exclusions":
      return (
        <>
          <LinesField
            {...p} field="doNotContact" label="Companies and people to leave alone" hint="One per line: a company website or an email address. You can paste a list." optional rows={7}
            placeholder={"currentcustomer.com\nsara@partner.ae"} mono
          />
          <ChipsField {...p} field="exclusions" label="Kinds of business to avoid" optional options={SUGGEST.exclusions} addLabel="Add another kind" />
        </>
      );
  }
}

type StringField = { [K in FieldName]: Profile[K] extends string ? K : never }[FieldName];
type ListField = Exclude<FieldName, StringField>;
type Common = FieldProps & { label: string; hint?: string; optional?: boolean };

function Heading({ id, label, hint, optional }: { id?: string; label: string; hint?: string; optional?: boolean }) {
  const text = <>{label}{optional && <span className="font-normal text-muted-foreground"> (optional)</span>}</>;
  return (
    <div className="flex flex-col gap-0.5">
      {id ? <label htmlFor={id} className="text-base font-semibold">{text}</label> : <span className="text-base font-semibold">{text}</span>}
      {hint && <span id={id && `${id}-hint`} className="text-sm text-muted-foreground">{hint}</span>}
    </div>
  );
}

const FieldError = ({ id, children }: { id: string; children?: string }) =>
  children ? <p id={id} role="alert" className="text-sm font-medium break-words text-destructive">{children}</p> : null;

const control = "border-input bg-background text-base aria-invalid:border-destructive";

function TextField({ values, errors, set, commit, field, label, hint, optional, rows, suggestions, ...rest }: Common & {
  field: StringField; rows?: number; suggestions?: string[]; placeholder?: string; autoComplete?: string; inputMode?: "url";
}) {
  const id = useId();
  const shared = {
    id, value: values[field], onBlur: commit, "aria-invalid": Boolean(errors[field]), "aria-describedby": `${id}-hint ${id}-err`,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(field, e.target.value), ...rest,
  };
  return (
    <div className="flex flex-col gap-2">
      <Heading id={id} label={label} hint={hint} optional={optional} />
      {suggestions && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => <Chip key={s} on={values[field] === s} onClick={() => { set(field, values[field] === s ? "" : s); commit(); }}>{s}</Chip>)}
        </div>
      )}
      {rows ? <Textarea rows={rows} className={control} {...shared} /> : <Input className={cn(control, "h-12")} {...shared} />}
      <FieldError id={`${id}-err`}>{errors[field]}</FieldError>
    </div>
  );
}

/** A list edited as plain lines, so people can paste from anywhere. */
function LinesField({ values, errors, set, commit, field, label, hint, optional, rows = 4, placeholder, mono }: Common & { field: ListField; rows?: number; placeholder?: string; mono?: boolean }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <Heading id={id} label={label} hint={hint} optional={optional} />
      <Textarea
        id={id} rows={rows} placeholder={placeholder} value={values[field].join("\n")} onBlur={commit}
        onChange={(e) => set(field, e.target.value === "" ? [] : e.target.value.split("\n"))}
        aria-invalid={Boolean(errors[field])} aria-describedby={`${id}-hint ${id}-err`}
        autoCapitalize={mono ? "none" : undefined} spellCheck={mono ? false : undefined} className={control}
      />
      <FieldError id={`${id}-err`}>{errors[field]}</FieldError>
    </div>
  );
}

function Chip({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button" aria-pressed={on} onClick={onClick}
      className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 py-2 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2", on ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-accent")}
    >
      {on && <Check className="size-4 shrink-0" strokeWidth={3} />}{children}
    </button>
  );
}

function ChipsField({ values, errors, set, commit, field, label, hint, optional, options, addLabel }: Common & { field: ListField; options: string[]; addLabel?: string }) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const selected = values[field];
  const all = [...options, ...selected.filter((v) => !options.includes(v))];
  const toggle = (v: string) => { set(field, selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]); commit(); };
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    const known = all.find((o) => o.toLowerCase() === v.toLowerCase()) ?? v;
    if (!selected.includes(known)) set(field, [...selected, known]);
    setDraft("");
    commit();
  };
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-3">
      <Heading label={label} hint={hint} optional={optional} />
      <div className="flex flex-wrap gap-2">{all.map((o) => <Chip key={o} on={selected.includes(o)} onClick={() => toggle(o)}>{o}</Chip>)}</div>
      {addLabel && (
        <div className="flex gap-2">
          {/* Leaving the box counts as adding, so a typed answer is never silently dropped. */}
          <Input
            id={id} aria-label={addLabel} placeholder={addLabel} value={draft} maxLength={200} onChange={(e) => setDraft(e.target.value)} onBlur={add}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} className={cn(control, "h-11")}
          />
          <button type="button" onClick={add} aria-label={`${addLabel}: add`} className="grid size-11 shrink-0 place-items-center rounded-md border border-input outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"><Plus className="size-5" /></button>
        </div>
      )}
      <FieldError id={`${id}-err`}>{errors[field]}</FieldError>
    </div>
  );
}
