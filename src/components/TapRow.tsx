"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { VISIBLE, rowValues, shiftCentre, type RowSpec } from "@/lib/tapRow";

/** Two digits fill the pill; "57.5", "45s" or "1m30" step down so they still fit. */
const textSize = (text: string) =>
  text.length <= 2
    ? "text-[26px]"
    : text.length === 3
      ? "text-[20px]"
      : text.length === 4
        ? "text-[17px]"
        : "text-[15px]";

const reduceMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A row of big numbers to tap (card ^kvfn1x). It opens with `centre` in the
 * middle; a tap picks a number; a swipe, or an arrow at either side, shows the
 * numbers further out. Swiping and the arrows only move the view — the pick
 * changes on a tap and nowhere else, so a swipe can never log a wrong number.
 *
 * Give it a `key` per set: it reads `centre` when it mounts, and doesn't jump
 * back to it after every tap, so the number under his thumb stays put.
 *
 * Pinch and double-tap zoom stay off here as everywhere (touch-action on
 * <html> and <NoPinchZoom />); the row repeats `pan-x pan-y` so a vertical
 * drag that starts on it still scrolls the page.
 */
export function TapRow({
  label,
  row,
  value,
  centre,
  marks = [],
  format = (v) => v,
  onChange,
}: {
  /** What the row is, for screen readers: "Reps", "Weight (kg)". */
  label: string;
  /** Which numbers it offers (src/lib/tapRow.ts). */
  row: RowSpec;
  /** The picked value; "" is a real value only if `values` holds "". */
  value: string;
  /** The value in the middle when the row opens. */
  centre: string;
  /** The plan's own numbers, dotted. */
  marks?: readonly string[];
  format?: (v: string) => string;
  onChange: (v: string) => void;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  // What it opened on stays in the row even when it is off the step grid (a
  // logged 61 kg, a 47 s plank), so picking another number never pulls it out
  // and shifts every number after it sideways.
  const [opened] = useState(() => [value, centre]);
  const values = rowValues(row, [...opened, value]);
  // Read once, when the row mounts.
  const [openOn] = useState(() => Math.max(0, values.indexOf(centre)));
  // The value in the middle of the view right now, for the arrows' ends.
  const [view, setView] = useState(openOn);
  const frame = useRef<number | null>(null);

  const itemWidth = () => (stripRef.current?.clientWidth ?? 0) / VISIBLE;

  // Open already centred, before the first paint. The strip is server-rendered
  // at scroll 0 and kept invisible until this has run, so the row never shows
  // the wrong numbers and then jumps.
  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollLeft = openOn * (el.clientWidth / VISIBLE);
    el.dataset.ready = "";
    return () => {
      if (frame.current != null) cancelAnimationFrame(frame.current);
    };
  }, [openOn]);

  const onScroll = () => {
    if (frame.current != null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const el = stripRef.current;
      const w = itemWidth();
      if (el && w > 0) setView(Math.round(el.scrollLeft / w));
    });
  };

  const move = (direction: -1 | 1) => {
    const el = stripRef.current;
    if (!el) return;
    const to = shiftCentre(view, direction, values.length);
    el.scrollTo({ left: to * itemWidth(), behavior: reduceMotion() ? "auto" : "smooth" });
  };

  const arrow =
    "grid h-14 w-9 shrink-0 place-items-center rounded-full text-2xl text-ink/60 transition-opacity duration-200 ease-out active:text-ink disabled:opacity-35 motion-reduce:transition-none";

  return (
    <div className="flex items-center gap-1 [touch-action:pan-x_pan-y]">
      <button
        type="button"
        onClick={() => move(-1)}
        disabled={view <= 0}
        aria-label={`${label}: lower`}
        className={arrow}
      >
        ‹
      </button>
      <div
        ref={stripRef}
        role="radiogroup"
        aria-label={label}
        onScroll={onScroll}
        className="flex min-w-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain opacity-0 transition-opacity duration-200 ease-out [scrollbar-width:none] data-[ready]:opacity-100 motion-reduce:transition-none [&::-webkit-scrollbar]:hidden"
      >
        {/* Room either side, so the first and the last number can sit in the middle. */}
        <span aria-hidden className="shrink-0 basis-2/5" />
        {values.map((v) => {
          const picked = v === value;
          const text = format(v);
          return (
            <button
              key={v === "" ? "blank" : v}
              type="button"
              role="radio"
              aria-checked={picked}
              aria-label={text}
              data-value={v}
              onClick={() => onChange(v)}
              className="shrink-0 basis-1/5 snap-center px-0.5"
            >
              {/* Picking changes colour only — never size or border. */}
              <span
                className={`flex h-14 flex-col items-center justify-center rounded-full transition-colors duration-200 ease-out motion-reduce:transition-none ${
                  picked ? "bg-ink text-canvas" : "bg-ink/6 text-ink"
                }`}
              >
                <span className={`display-num font-extrabold leading-none ${textSize(text)}`}>
                  {text}
                </span>
                <span
                  aria-hidden
                  className={`mt-1 size-1 rounded-full bg-current ${
                    marks.includes(v) ? "opacity-60" : "opacity-0"
                  }`}
                />
              </span>
            </button>
          );
        })}
        <span aria-hidden className="shrink-0 basis-2/5" />
      </div>
      <button
        type="button"
        onClick={() => move(1)}
        disabled={view >= values.length - 1}
        aria-label={`${label}: higher`}
        className={arrow}
      >
        ›
      </button>
    </div>
  );
}
