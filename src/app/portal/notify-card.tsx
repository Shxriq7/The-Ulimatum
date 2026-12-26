"use client";
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { currentDevice, deviceInput, pushSupported, subscribeDevice, turnedOff } from "@/lib/push-device";
import { forgetDevice, saveDevice } from "./actions";

const HIDE_KEY = "notify-card-hidden";
type State = "loading" | "off" | "on" | "blocked";

/** Turn on a notification for each new opportunity. Hidden where the browser can't do it: on iPhone, that's everywhere but the installed app. */
export function NotifyCard({ serverKey, dismissible }: { serverKey: string | null; dismissible?: boolean }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    async function check(): Promise<State> {
      if (!serverKey || !pushSupported()) return "loading";
      if (Notification.permission === "denied") return "blocked";
      if (Notification.permission !== "granted" || turnedOff.get()) return "off";
      // Already allowed: make sure we still know this device. Phones replace the address now and then.
      try {
        return (await saveDevice(deviceInput(await subscribeDevice(serverKey)), false)) ? "on" : "off";
      } catch {
        return "off";
      }
    }
    check().then((s) => { if (!gone) setState(s); });
    return () => { gone = true; };
  }, [serverKey]);

  if (state === "loading" || !serverKey) return null;
  if (dismissible && !note && (state !== "off" || isHidden())) return null;

  const turnOn = async () => {
    setBusy(true);
    setNote(null);
    try {
      // Ask first and directly from the tap: iPhones refuse if anything slow happens before it.
      const answer = await Notification.requestPermission();
      if (answer !== "granted") {
        setState(answer === "denied" ? "blocked" : "off");
        if (answer === "denied") setNote("Notifications are blocked.");
        return;
      }
      const sent = await saveDevice(deviceInput(await subscribeDevice(serverKey)), true);
      turnedOff.set(false);
      setState("on");
      setNote(sent ? "Done. We just sent you one, so you know what it looks like." : "They're on, but the test didn't go through. If you miss a reply, turn them off and on again.");
    } catch {
      setNote("That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async () => {
    setBusy(true);
    setNote(null);
    try {
      turnedOff.set(true);
      const device = await currentDevice();
      if (device) {
        await device.unsubscribe();
        await forgetDevice(device.endpoint);
      }
      setState("off");
    } catch {
      setNote("That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  const hide = () => {
    try { localStorage.setItem(HIDE_KEY, "1"); } catch { /* private mode: hide it for this visit */ }
    setState("loading");
  };

  return (
    <section aria-label="Notifications" className="flex flex-col gap-4 rounded-xl bg-secondary p-5">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary text-white"><Bell className="size-6" aria-hidden /></span>
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-bold tracking-tight">{state === "on" ? "Notifications are on" : "Know when someone says yes"}</h2>
          <p className="text-base text-muted-foreground">
            {state === "on" && "This device gets a notification when someone wants to talk."}
            {state === "off" && "Get a notification on this device when someone wants to talk. Nothing else."}
            {state === "blocked" && "Notifications are blocked on this device. Allow them for The Ultimatum in your phone or browser settings, then come back here."}
          </p>
        </div>
      </div>
      {state !== "blocked" && !(dismissible && state === "on") && (
        <div className="flex flex-wrap gap-3">
          {state === "off" && <Button type="button" onClick={turnOn} disabled={busy} className="h-12 px-6 text-base">{busy ? "Turning on…" : "Turn on notifications"}</Button>}
          {state === "on" && <Button type="button" variant="outline" onClick={turnOff} disabled={busy} className="h-12 px-6 text-base">Turn off</Button>}
          {dismissible && <Button type="button" variant="ghost" onClick={hide} className="h-12 px-4 text-base">Not now</Button>}
        </div>
      )}
      <p role="status" className="text-base empty:hidden">{state !== "blocked" && note}</p>
    </section>
  );
}

function isHidden() {
  try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; }
}
