import { Suspense } from "react";
import { TrackerApp } from "@/components/TrackerApp";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";

export default function Home() {
  return (
    <>
      <Suspense
        fallback={
          <div className="flex h-[100dvh] items-center justify-center bg-[var(--c2-bg)]">
            <p className="c2-eyebrow text-[var(--c2-muted)]">Loading tracker…</p>
          </div>
        }
      >
        <TrackerApp />
      </Suspense>
      <ServiceWorkerRegister />
    </>
  );
}