"use client";
import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";

export function PasswordInput({ label, hint, value, onChange, ...props }: { label: string; hint?: string; value: string; onChange: (v: string) => void; autoComplete: "current-password" | "new-password"; minLength?: number }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      <div className="relative">
        <Input id={id} name="password" type={shown ? "text" : "password"} required maxLength={72} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint && `${id}-hint`} className="h-12 border-input pr-12 text-base" {...props} />
        <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)} className="absolute right-0.5 top-0.5 grid size-11 place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {shown ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </div>
      {hint && <p id={`${id}-hint`} className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}
