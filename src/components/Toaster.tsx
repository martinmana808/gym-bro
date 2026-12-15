"use client";

import { useEffect, useState } from "react";
import { onToast, TOAST_MS, type Toast } from "@/lib/toast";

/** How long the fade-out takes; it is removed once that is over. */
const OUT_MS = 200;

/**
 * Shows the latest toast just above the bottom chrome. It floats there
 * (absolutely placed on the chrome's top edge) instead of taking room, so the
 * page never shifts when it comes or goes. A new toast replaces the one on
 * screen and starts its own timer.
 */
export function Toaster() {
  const [toast, setToast] = useState<(Toast & { leaving: boolean }) | null>(null);

  useEffect(() => onToast((t) => setToast({ ...t, leaving: false })), []);

  useEffect(() => {
    if (!toast) return;
    if (!toast.leaving) {
      const id = setTimeout(() => setToast((c) => (c?.id === toast.id ? { ...c, leaving: true } : c)), TOAST_MS);
      return () => clearTimeout(id);
    }
    const id = setTimeout(() => setToast((c) => (c?.id === toast.id ? null : c)), OUT_MS);
    return () => clearTimeout(id);
  }, [toast]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-x-0 bottom-full flex justify-center px-6 pb-3"
    >
      {toast && (
        <p key={toast.id} className="toast" data-state={toast.leaving ? "closed" : "open"}>
          <CheckIcon />
          {toast.message}
        </p>
      )}
    </div>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}
