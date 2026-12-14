"use client";

import { useEffect, useRef, useState } from "react";
import type { LifeDataView } from "@/lib/lifeData";

/** How often the session page asks again while the Mac hasn't written it yet. */
const POLL_EVERY_MS = 15_000;
/** And for how long: the Mac writes within a minute or two when it's awake. */
const POLL_FOR_MS = 20 * 60_000;

/**
 * "Life data: escrito 21:56" / "esperando a la Mac" / "no se pudo escribir
 * (…)": whether the session made it into Gym-bro.md, small, under the session.
 *
 * With `poll` (the session page, right after Finish) it asks again every few
 * seconds until the block is written, so the line turns into "escrito" on its
 * own. A new state rises into place; a line that arrives after the page has
 * loaded opens its own room instead of pushing the page down.
 */
export function LifeDataLine({
  sessionId,
  initial,
  poll = false,
  className = "",
}: {
  sessionId: string;
  initial: LifeDataView | null;
  poll?: boolean;
  className?: string;
}) {
  const [view, setView] = useState(initial);
  const [changed, setChanged] = useState(false);
  const last = useRef(initial?.text ?? null);

  useEffect(() => {
    if (!poll || view?.kind === "written") return;
    const until = Date.now() + POLL_FOR_MS;
    let stopped = false;
    const ask = async () => {
      if (stopped || document.visibilityState !== "visible" || Date.now() > until) return;
      try {
        const res = await fetch(`/api/lifedata/status?session=${sessionId}`, { cache: "no-store" });
        if (!res.ok) return;
        const { view: next } = (await res.json()) as { view: LifeDataView | null };
        if (stopped || (next?.text ?? null) === last.current) return;
        last.current = next?.text ?? null;
        setChanged(true);
        setView(next);
      } catch {
        // No signal: the line stays as it was and the next tick tries again.
      }
    };
    const timer = setInterval(ask, POLL_EVERY_MS);
    const onVisible = () => void ask();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll, sessionId, view?.kind]);

  const dot =
    view?.kind === "written" ? "bg-ok" : view?.kind === "failed" ? "bg-alert" : "bg-ink/35";
  return (
    <div className={`reveal ${className}`} data-open={view ? "true" : "false"}>
      <div>
        {view && (
          <p
            key={view.text}
            data-lifedata={view.kind}
            className={`flex items-start gap-1.5 text-xs leading-snug ${
              view.kind === "failed" ? "text-alert" : "text-ink/60"
            } ${changed ? "rise-in" : ""}`}
          >
            <span aria-hidden className={`mt-[0.3rem] inline-block size-1.5 shrink-0 rounded-full ${dot}`} />
            <span className="min-w-0">{view.text}</span>
          </p>
        )}
      </div>
    </div>
  );
}
