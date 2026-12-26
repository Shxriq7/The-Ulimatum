"use client";
import { useState, useSyncExternalStore } from "react";
import { Mark } from "@/components/brand/brand";
import { Button } from "@/components/ui/button";

const HIDE_KEY = "install-card-hidden";
type Mode = "none" | "prompt" | "ios" | "android";

function mode(): Mode {
  const nav = navigator as Navigator & { standalone?: boolean };
  if (matchMedia("(display-mode: standalone)").matches || nav.standalone) return "none"; // already the app
  if (window.__installPrompt) return "prompt";
  // iPads call themselves Macs, but Macs have no touch screen.
  if (/iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)) return "ios";
  return /Android/.test(nav.userAgent) ? "android" : "none";
}

const hidden = () => {
  try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; }
};
const subscribe = (cb: () => void) => {
  window.addEventListener("installprompt-ready", cb);
  return () => window.removeEventListener("installprompt-ready", cb);
};

const STEPS = {
  ios: ["Open this page in Safari. If you came from WhatsApp, you may be in WhatsApp's own browser.", "Tap Share. On newer iPhones it's in the menu next to the address.", "Scroll down and tap Add to Home Screen, then Add.", "Open it from your home screen and sign in. The iPhone asks for this once."],
  android: ["Open this page in Chrome.", "Tap the three dots at the top right.", "Tap Add to home screen, then Install."],
};

/** Offers a one-tap install where the browser allows it, and the steps where it doesn't. Hidden inside the installed app. */
export function InstallCard({ dismissible }: { dismissible?: boolean }) {
  const how = useSyncExternalStore<Mode>(subscribe, mode, () => "none");
  const wasHidden = useSyncExternalStore(subscribe, hidden, () => true);
  const [closed, setClosed] = useState(false);
  if (how === "none" || (dismissible && (wasHidden || closed))) return null;

  const hide = () => {
    try { localStorage.setItem(HIDE_KEY, "1"); } catch { /* private mode: hide it for this visit */ }
    setClosed(true);
  };
  const install = async () => {
    const e = window.__installPrompt;
    if (!e) return;
    window.__installPrompt = null; // the browser allows each prompt once
    await e.prompt();
    window.dispatchEvent(new Event("installprompt-ready"));
  };

  return (
    <section aria-label="Add to your phone" className="flex flex-col gap-4 rounded-xl bg-secondary p-5">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary text-white"><Mark /></span>
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-bold tracking-tight">Keep this on your home screen</h2>
          <p className="text-base text-muted-foreground">Open it like any other app. You can also turn on a notification for when someone wants to talk.</p>
        </div>
      </div>
      {how !== "prompt" && (
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-base marker:font-semibold">{STEPS[how].map((s) => <li key={s} className="pl-1">{s}</li>)}</ol>
      )}
      {(how === "prompt" || dismissible) && (
        <div className="flex flex-wrap gap-3">
          {how === "prompt" && <Button type="button" onClick={install} className="h-12 px-6 text-base">Add to home screen</Button>}
          {dismissible && <Button type="button" variant="ghost" onClick={hide} className="h-12 px-4 text-base">Not now</Button>}
        </div>
      )}
    </section>
  );
}
