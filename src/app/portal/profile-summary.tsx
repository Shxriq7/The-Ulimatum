import Link from "next/link";
import { isEmpty, STEPS, type FieldName, type Profile } from "@/lib/profile";

const LABELS: Record<FieldName, string> = {
  name: "Company", website: "Website", about: "About", summary: "What you sell", valueProps: "Why customers choose you", callToAction: "Next step for an opportunity",
  markets: "Where", industries: "Kinds of business", roles: "Decision makers", companySizes: "Company size", qualificationCriteria: "Worth your time if",
  proofPoints: "Results and credentials", tone: "How you sound", avoid: "Never say", exclusions: "Kinds to avoid", doNotContact: "Leave alone",
};
const LISTED: FieldName[] = ["valueProps", "qualificationCriteria", "proofPoints", "avoid", "doNotContact"];
const MAX = 8;

/** Every answer, grouped by step. In setup `onEdit` jumps back; in the portal each group links to its own page. */
export function ProfileSummary({ profile, onEdit }: { profile: Profile; onEdit?: (step: number) => void }) {
  const edit = "inline-flex min-h-11 items-center px-2 -mr-2 text-base font-semibold text-primary underline-offset-4 hover:underline";
  return (
    <div className="flex flex-col divide-y border-y">
      {STEPS.map((s, n) => {
        const filled = s.fields.filter((f) => !isEmpty(profile[f]));
        return (
          <section key={s.id} className="flex flex-col gap-3 py-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-bold tracking-tight">{s.label}</h2>
              {onEdit
                ? <button type="button" className={edit} onClick={() => onEdit(n)} aria-label={`Edit ${s.label}`}>Edit</button>
                : <Link className={edit} href={`/portal/profile/${s.id}`} aria-label={`Edit ${s.label}`}>Edit</Link>}
            </div>
            {filled.length === 0 && (
              <p className="text-base text-muted-foreground">{s.id === "proof" ? "Nothing yet. One real result makes an email much easier to believe, so add one if you have it." : "Nothing here yet."}</p>
            )}
            <dl className="flex flex-col gap-3">
              {filled.map((f) => {
                const v = profile[f];
                const items = Array.isArray(v) ? v.filter((x) => x.trim()) : [];
                return (
                  <div key={f} className="grid gap-0.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-4">
                    <dt className="text-sm text-muted-foreground sm:pt-0.5">{LABELS[f]}</dt>
                    <dd className="min-w-0 text-base break-words whitespace-pre-line">
                      {!Array.isArray(v) ? v : LISTED.includes(f)
                        ? <>{items.slice(0, MAX).join("\n")}{items.length > MAX && <span className="text-muted-foreground">{`\nand ${items.length - MAX} more`}</span>}</>
                        : items.join("; ")}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        );
      })}
    </div>
  );
}
