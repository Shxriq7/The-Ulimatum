/**
 * Android and desktop Chrome offer installation through an event that fires once, often before React is
 * ready or on an earlier page. This runs inline in the root layout and keeps it for the install card.
 */
export const CATCH_INSTALL_PROMPT = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__installPrompt=e;dispatchEvent(new Event("installprompt-ready"))});addEventListener("appinstalled",function(){window.__installPrompt=null;dispatchEvent(new Event("installprompt-ready"))})`;

export type InstallPrompt = Event & { prompt(): Promise<{ outcome: "accepted" | "dismissed" }> };

declare global {
  interface Window {
    __installPrompt?: InstallPrompt | null;
  }
}
