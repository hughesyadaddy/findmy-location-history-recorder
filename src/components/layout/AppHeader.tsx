"use client";

export function AppHeader({
  onFitAll,
  mock,
}: {
  onFitAll: () => void;
  mock: boolean;
}) {
  return (
    <header className="fmt-header pointer-events-auto">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight">Find My Tracker</h1>
        <p className="text-xs text-[var(--muted)]">Friends & family</p>
      </div>
      <div className="flex items-center gap-2">
        {mock && (
          <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
            Mock
          </span>
        )}
        <button type="button" className="fmt-secondary-btn" onClick={onFitAll}>
          Fit all
        </button>
      </div>
    </header>
  );
}