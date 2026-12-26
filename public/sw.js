// Service worker: shows notifications and opens the right page when one is tapped. It doesn't cache anything.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* show the fallback: phones block apps that receive a push and show nothing */ }
  e.waitUntil(
    self.registration.showNotification(d.title || "The Ultimatum", {
      body: d.body || "Open the app to see what's new.",
      icon: "/icon-192.png",
      badge: "/badge-96.png",
      tag: d.tag,
      data: { url: d.url || "/portal" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/portal", self.location.origin).href;
  e.waitUntil(
    (async () => {
      const open = (await self.clients.matchAll({ type: "window" })).find((c) => new URL(c.url).pathname.startsWith("/portal"));
      // Someone in the middle of editing their answers keeps that page: open a new one instead.
      if (open && new URL(open.url).pathname === "/portal") {
        try {
          await open.focus();
          await open.navigate(url);
          return;
        } catch { /* not allowed on this browser */ }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
