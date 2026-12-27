const files = [
  "/",
  "/activity.svg",
  "/arrow-right.svg",
  "/au.svg",
  "/bell-ring.svg",
  "/bell.svg",
  "/chart-no-axes-column.svg",
  "/chevron-right.svg",
  "/circle-check.svg",
  "/goal.svg",
  "/in.svg",
  "/log-out.svg",
  "/logo.svg",
  "/map-pin.svg",
  "/messages-square.svg",
  "/mic.svg",
  "/radio.svg",
  "/send-horizontal.svg",
  "/sparkles.svg",
  "/target.svg",
  "/trophy.svg",
  "/user-round.svg",
  "/wifi-off.svg",
  "/x.svg",
  "/zap.svg",
  "/app.js",
  "/font.woff2",
  "/stadium.webp",
  "/style.css",
  "/manifest.json",
];
self.oninstall = (e) =>
  e.waitUntil(
    caches
      .open("krik2")
      .then((c) => c.addAll(files))
      .then(() => self.skipWaiting()),
  );
self.onfetch = (e) => {
  if (files.includes(new URL(e.request.url).pathname))
    e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
};

self.onactivate = (e) =>
  e.waitUntil(Promise.all([caches.delete("krik1"), self.clients.claim()]));
