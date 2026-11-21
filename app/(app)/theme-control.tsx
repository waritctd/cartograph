"use client";

import { useSyncExternalStore } from "react";

const modes = ["system", "light", "dark"] as const;
type Mode = (typeof modes)[number];
const KEY = "theme";

const isMode = (v: string | null): v is Mode => modes.some((m) => m === v);

const toMode = (v: string | null): Mode => (isMode(v) ? v : "system");

// The root attribute is the source of truth: the boot script and set() always
// write it, so it stays correct even when localStorage is blocked.
const read = (): Mode => toMode(document.documentElement.dataset.theme ?? null);

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((cb) => cb());

// Other tabs only fire "storage"; apply their value to this tab's root
// (null = key cleared = system) before re-rendering.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    document.documentElement.dataset.theme = toMode(e.newValue);
    notify();
  });
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

function set(mode: Mode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {}
  document.documentElement.dataset.theme = mode;
  notify();
}

export function ThemeControl() {
  // Server snapshot is "system"; the client re-reads after hydration.
  const current = useSyncExternalStore(subscribe, read, () => "system");
  return (
    <div role="group" aria-label="Theme" className="flex rounded-sm border border-border bg-background text-[11px]">
      {modes.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={current === m}
          onClick={() => set(m)}
          className="px-1.5 py-0.5 text-muted hover:text-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground"
        >
          {m}
        </button>
      ))}
    </div>
  );
}
