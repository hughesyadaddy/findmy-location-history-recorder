/**
 * Kill-switch service worker: clears legacy fmt-* caches and unregisters itself.
 * Never installs a fetch handler; does not cache `/`, `/index.html`, or `/auth/*`.
 */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.registration.unregister();
      await self.clients.claim();
    })(),
  );
});