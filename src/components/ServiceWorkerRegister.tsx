"use client";

import { useEffect } from "react";

/** One-time cleanup of legacy cache-first service workers (fmt-shell-v*). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const reg of registrations) {
          void reg.unregister();
        }
      });
    }

    if ("caches" in window) {
      void caches.keys().then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith("fmt-")).map((k) => caches.delete(k)),
        ),
      );
    }
  }, []);

  return null;
}