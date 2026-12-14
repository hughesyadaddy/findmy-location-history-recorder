"use client";

import { useEffect } from "react";
import { getBasePath } from "@/lib/config";

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const base = getBasePath();
    void navigator.serviceWorker.register(`${base}/sw.js`, { scope: base || "/" });
  }, []);
  return null;
}