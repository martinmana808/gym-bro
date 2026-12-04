"use client";

import type { ReactNode } from "react";
import type { ActiveSessionView } from "@/lib/activeSession";

/** Height the widget occupies, reserved at the bottom of every page. */
export const WIDGET_SPACE = "6.5rem";

/**
 * The widget used to colour-code its four states — lime working, sky resting,
 * amber done. With one ink there is no colour to code with, and it turns out
 * nothing was lost: every state already names itself in the title ("Resting"
 * with a countdown, "Paused", "All sets logged", or the exercise you're on).
 * The only thing worth saying twice is that a paused session isn't counting
 * anything, so that one goes quiet.
 */
const dim = (mode: string) => mode === "paused";

/**
 * The one session widget, shared by every page. Same shape everywhere so it
 * doesn't visually jump when you move in and out of the session: only the
 * trailing controls differ — a chevron elsewhere, sets/pause/stop on the
 * session itself.
 */
export function SessionWidget({
  view,
  trailing,
}: {
  view: ActiveSessionView;
  trailing: ReactNode;
}) {
  const quiet = dim(view.mode);
  // Sits flush on the tab bar: a panel of ink over the volt page, rounded on
  // top only. The fill is what separates it — no border, no shadow.
  return (
    <div className="mx-auto w-full max-w-md rounded-t-[1.25rem] bg-ink/6 px-5 pb-3 pt-3 backdrop-blur">
      {/* How much of the workout is logged. */}
      <div className="h-1 w-full overflow-hidden rounded-full bg-ink/12">
        <div
          className={`h-full rounded-full transition-all duration-500 ${quiet ? "bg-ink/35" : "bg-ink"}`}
          style={{ width: `${Math.round(view.progress * 100)}%` }}
        />
      </div>

      <div className="mt-2.5 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-xl font-extrabold tracking-[-0.03em] ${quiet ? "text-ink/60" : "text-ink"}`}
          >
            {view.title}
            {view.timer && <span className="display-num ml-2">{view.timer}</span>}
          </p>
          <p className="mt-0.5 flex items-baseline gap-2.5 text-sm">
            <span className={`truncate ${quiet ? "text-ink/60" : "text-ink"}`}>{view.subtitle}</span>
            {view.position && (
              <span className="shrink-0 text-ink/60 metric">{view.position}</span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">{trailing}</div>
      </div>
    </div>
  );
}

const ICON_BUTTON =
  "grid size-11 shrink-0 place-items-center rounded-full bg-ink/12 text-ink transition hover:bg-ink/20 active:scale-95 disabled:opacity-40";

export function PauseButton({
  paused,
  onClick,
  disabled,
}: {
  paused: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={paused ? "Resume workout" : "Pause workout"}
      title={paused ? "Resume workout" : "Pause workout"}
      className={ICON_BUTTON}
    >
      <svg width="17" height="17" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
        {paused ? (
          <path d="M4 2.5v11l9-5.5-9-5.5Z" />
        ) : (
          <>
            <rect x="3.5" y="2.5" width="3.5" height="11" rx="1.2" />
            <rect x="9" y="2.5" width="3.5" height="11" rx="1.2" />
          </>
        )}
      </svg>
    </button>
  );
}

/**
 * Toggles the all-sets grid. The icon flips to a single row when the grid is
 * open, so the same button reads as "back to one set".
 */
export function SetsButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-label={open ? "Back to the current set" : "Show all sets"}
      title={open ? "Back to the current set" : "Show all sets"}
      className={ICON_BUTTON}
    >
      {open ? (
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden>
          <rect x="2" y="7.5" width="3" height="3" rx="1" />
          <rect x="7.5" y="7.5" width="3" height="3" rx="1" />
          <rect x="13" y="7.5" width="3" height="3" rx="1" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden>
          {[2, 7.5, 13].map((y) =>
            [2, 7.5, 13].map((x) => (
              <rect key={`${x}-${y}`} x={x} y={y} width="3" height="3" rx="1" />
            )),
          )}
        </svg>
      )}
    </button>
  );
}
