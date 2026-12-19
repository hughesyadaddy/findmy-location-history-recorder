import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";

export default function Home() {
  return (
  <>
      <main className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center c2-mobile-chrome">
        <p className="c2-eyebrow">Sea Trials C2</p>
        <h1 className="c2-display text-3xl text-[var(--c2-paper)] sm:text-4xl">
          Find My Tracker
        </h1>
        <p className="max-w-md text-sm leading-relaxed text-[var(--c2-muted)]">
          Nautical rebuild foundation is ready. Wave 1 shards will mount the
          live map, history timeline, and URL-synced controls here.
        </p>
        <div
          id="c2-map-container"
          className="mt-4 h-48 w-full max-w-lg rounded-2xl border border-[var(--c2-border)] bg-[var(--c2-map-fallback)]"
          aria-hidden
        />
      </main>
      <ServiceWorkerRegister />
    </>
  );
}