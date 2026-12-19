"use client";

import clsx from "clsx";
import { Pencil } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type Props = {
  title: string;
  isUnknown: boolean;
  disabled?: boolean;
  onSave: (name: string) => void | Promise<void>;
  className?: string;
};

export function InlinePlaceName({
  title,
  isUnknown,
  disabled,
  onSave,
  className,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const startEdit = useCallback(() => {
    if (disabled || busy) return;
    setValue(isUnknown ? "" : title);
    setEditing(true);
  }, [busy, disabled, isUnknown, title]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const cancel = () => {
    setEditing(false);
    setValue("");
  };

  const commit = async () => {
    const name = value.trim();
    if (!name) return;
    setBusy(true);
    try {
      await onSave(name);
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <div
        className={clsx("flex flex-wrap items-center gap-2", className)}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Custom place name"
          className="min-w-0 flex-1 rounded-lg border border-[var(--c2-border)] bg-[var(--c2-panel-strong)] px-2 py-1 text-base text-[var(--c2-paper)] sm:text-sm outline-none focus:border-[var(--c2-sky)]"
          onKeyDown={(e) => {
            if (e.key === "Enter") void commit();
            if (e.key === "Escape") cancel();
          }}
          disabled={busy}
        />
        <button
          type="button"
          className="rounded-lg bg-[var(--c2-petrol)] px-2 py-1 text-xs font-semibold text-[var(--c2-deep)] disabled:opacity-50"
          onClick={() => void commit()}
          disabled={busy || !value.trim()}
        >
          Save
        </button>
        <button
          type="button"
          className="rounded-lg border border-[var(--c2-border)] px-2 py-1 text-xs font-semibold text-[var(--c2-muted)]"
          onClick={cancel}
          disabled={busy}
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className={clsx(
        "fmt-inline-place-name group inline-flex max-w-full items-center gap-1.5 text-left",
        disabled ? "cursor-default" : "cursor-text",
        className,
      )}
      onClick={(e) => {
        e.stopPropagation();
        startEdit();
      }}
      disabled={disabled}
      aria-label={isUnknown ? "Name this place" : `Rename ${title}`}
    >
      <span className="c2-display truncate text-base text-[var(--c2-paper)] sm:text-sm">
        {title}
      </span>
      {!disabled ? (
        <Pencil
          className="h-3 w-3 shrink-0 text-[var(--c2-muted)] opacity-0 transition-opacity group-hover:opacity-100"
          aria-hidden
        />
      ) : null}
    </button>
  );
}