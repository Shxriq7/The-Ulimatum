"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FieldErrors, FieldName, Profile } from "@/lib/profile";
import { saveAnswers } from "./actions";

export type SaveStatus = "idle" | "saving" | "saved" | "invalid" | "offline";

/**
 * Form state for the profile questions, with autosave: shortly after typing stops, when a field
 * loses focus, and when the page is hidden (phones kill background tabs). Failed saves are kept and retried.
 */
export function useAnswers(initial: Profile, { autosave }: { autosave: boolean }) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<SaveStatus>("idle");
  const latest = useRef(initial);
  const dirty = useRef(new Set<FieldName>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** Send everything unsaved. Returns field errors, or null if the save didn't reach the server. */
  const send = useCallback(async (opts: { step?: number; quiet?: boolean }): Promise<FieldErrors | null> => {
    clearTimeout(timer.current);
    const fields = [...dirty.current];
    if (!fields.length && opts.step === undefined) return {};
    dirty.current.clear();
    setStatus("saving");
    try {
      const errs = await saveAnswers(Object.fromEntries(fields.map((f) => [f, latest.current[f]])), opts.step);
      const bad = Object.keys(errs) as FieldName[];
      bad.forEach((f) => dirty.current.add(f)); // still unsaved
      if (!opts.quiet) setErrors((prev) => ({ ...prev, ...errs }));
      setStatus(bad.length ? "invalid" : dirty.current.size ? "saving" : "saved");
      return errs;
    } catch {
      fields.forEach((f) => dirty.current.add(f));
      setStatus("offline");
      return null;
    }
  }, []);

  /**
   * One save at a time. Tapping Continue also blurs the field, so two saves start together: the second must
   * wait to learn what the first one rejected, or a bad answer would slip through to the next step.
   */
  const flush = useCallback((opts: { step?: number; quiet?: boolean } = {}) => {
    const run = queue.current.then(() => send(opts));
    queue.current = run;
    return run;
  }, [send]);

  const set = useCallback(<K extends FieldName>(field: K, value: Profile[K]) => {
    latest.current = { ...latest.current, [field]: value };
    dirty.current.add(field);
    setValues(latest.current);
    setErrors((prev) => ({ ...prev, [field]: undefined }));
    if (!autosave) return;
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush({ quiet: true }), 1200);
  }, [autosave, flush]);

  const commit = useCallback(() => {
    if (autosave && dirty.current.size) void flush();
  }, [autosave, flush]);

  useEffect(() => {
    if (!autosave) return;
    const retry = () => { if (dirty.current.size) void flush({ quiet: true }); };
    const onHide = () => { if (document.visibilityState === "hidden") retry(); };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("online", retry);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("online", retry);
      clearTimeout(timer.current);
    };
  }, [autosave, flush]);

  return { values, errors, setErrors, status, setStatus, set, commit, flush, latest };
}
