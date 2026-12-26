"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

const STALE_MS = 60_000;

/** An installed app comes back exactly as it was left, even days later. Load fresh numbers when it does. */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    let left = Date.now();
    const onChange = () => {
      if (document.visibilityState === "hidden") left = Date.now();
      else if (Date.now() - left > STALE_MS) router.refresh();
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [router]);
  return null;
}
