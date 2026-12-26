/** This browser's side of notifications. Client only. */
const OFF_KEY = "notifications-off";

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export const turnedOff = {
  get: () => { try { return localStorage.getItem(OFF_KEY) === "1"; } catch { return false; } },
  set: (v: boolean) => { try { if (v) localStorage.setItem(OFF_KEY, "1"); else localStorage.removeItem(OFF_KEY); } catch { /* private mode */ } },
};

const b64url = (b: ArrayBuffer | null) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "");

export async function currentDevice() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Subscribe, or return the existing subscription. One made with an older server key can't receive anything, so replace it. */
export async function subscribeDevice(serverKey: string) {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  const reg = await navigator.serviceWorker.ready;
  const old = await reg.pushManager.getSubscription();
  if (old && b64url(old.options.applicationServerKey) === serverKey) return old;
  await old?.unsubscribe();
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey });
}

export const deviceInput = (s: PushSubscription) => ({ endpoint: s.endpoint, p256dh: b64url(s.getKey("p256dh")), auth: b64url(s.getKey("auth")) });
