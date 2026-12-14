// The row of big numbers a set is logged with (card ^kvfn1x): the set's
// target in the middle and already picked, a tap on any other number picks
// that one, and a swipe or an arrow shows the numbers further out. No sheet,
// no wheel, no keyboard.
//
// What the row opens on is the form's seed (src/lib/setSeed.ts): the target,
// or what was logged when the set is being corrected. This file only decides
// which numbers the row offers and how it moves.

import { formatSeconds, numberOptions, type WeightUnit } from "@/lib/workout";

/** Numbers on screen at once: the middle one and two either side. */
export const VISIBLE = 5;
/** How far an arrow moves the row. One less than a screenful, so one number
 * from before stays on screen and he never loses his place. */
export const PAGE = VISIBLE - 1;

export type RowSpec = { min: number; max: number; step: number; blank: boolean };

export const REPS_ROW: RowSpec = { min: 0, max: 60, step: 1, blank: false };
export const SECONDS_ROW: RowSpec = { min: 5, max: 300, step: 5, blank: false };

/** kg in 2.5s (so the row reads ± 2.5 and ± 5 around the middle), bricks in
 * ones. Both start with "" — no weight — for bodyweight work. */
export function weightRow(unit: WeightUnit): RowSpec {
  return unit === "bricks"
    ? { min: 1, max: 25, step: 1, blank: true }
    : { min: 2.5, max: 300, step: 2.5, blank: true };
}

const isNumber = (v: string) => v.trim() !== "" && Number.isFinite(Number(v));

/**
 * Every value a row offers, in order: "" first when the row allows no value,
 * then min..max by step. A value off that grid — a logged 47 s, a target of
 * 21 kg, 70 reps — is slotted in where it belongs, so the number he logged or
 * was told is always there to land on.
 */
export function rowValues(spec: RowSpec, keep: readonly string[]): string[] {
  const out = numberOptions(spec.min, spec.max, spec.step);
  for (const v of keep) {
    if (isNumber(v) && !out.includes(v)) out.push(v);
  }
  out.sort((a, b) => Number(a) - Number(b));
  return spec.blank ? ["", ...out] : out;
}

/** The value in the middle when the row opens: the picked one, else the fallback. */
export function rowCentre(picked: string, fallback: string): string {
  return picked !== "" ? picked : fallback;
}

/**
 * Where the reps row opens when nothing is picked — a set to failure he has
 * never logged. Near the last set of the same exercise today if there was one,
 * else 10. Only a place to look: nothing is picked for him.
 */
export function repsFallback(lastRepsThisSession: number | null | undefined): string {
  return `${lastRepsThisSession ?? 10}`;
}

/** The numbers on screen with `centre` in the middle. It runs short at either
 * end of the row rather than inventing numbers. */
export function visibleAround(values: readonly string[], centre: string): string[] {
  const i = values.indexOf(centre);
  if (i === -1) return [];
  const half = Math.floor(VISIBLE / 2);
  return values.slice(Math.max(0, i - half), i + half + 1);
}

/** Where an arrow moves the middle of the row: PAGE values along, inside the row. */
export function shiftCentre(index: number, direction: -1 | 1, count: number): number {
  return Math.min(count - 1, Math.max(0, index + direction * PAGE));
}

/**
 * The plan's own numbers, marked with a dot so the target still shows after
 * he picks something else: the rep target (every number of a range), the
 * planned time, the planned weight. A set to failure has none.
 */
export function planMarks(
  e: {
    measurement: "reps" | "time";
    repScheme: "fixed" | "range" | "failure" | null;
    repsMin: number | null;
    repsMax: number | null;
    timeSeconds: number | null;
    targetWeight: number | null;
  },
  row: "reps" | "seconds" | "weight",
): string[] {
  if (row === "weight") return e.targetWeight == null ? [] : [`${e.targetWeight}`];
  if (row === "seconds") return e.timeSeconds == null ? [] : [`${e.timeSeconds}`];
  if (e.measurement !== "reps" || e.repScheme === "failure" || e.repsMin == null) return [];
  if (e.repScheme === "range" && e.repsMax != null) {
    return Array.from({ length: Math.max(0, e.repsMax - e.repsMin + 1) }, (_, i) => `${e.repsMin! + i}`);
  }
  return [`${e.repsMin}`];
}

/** How a row value reads on its button: "—" for no weight, "45s" / "1m30" for time. */
export function rowLabel(value: string, row: "reps" | "seconds" | "weight"): string {
  if (value === "") return "—";
  return row === "seconds" ? formatSeconds(Number(value)) : value;
}

/**
 * What Log set will save, on the button itself — the picked number can be
 * scrolled out of sight, so the button says it. "60 kg × 13" | "13 reps" |
 * "45s"; "" while the count is still to be picked.
 */
export function formatPick(p: {
  weight: string;
  reps: string;
  seconds: string;
  unit: WeightUnit;
  isTime: boolean;
}): string {
  const count = p.isTime
    ? p.seconds === ""
      ? ""
      : formatSeconds(Number(p.seconds))
    : p.reps;
  if (count === "") return "";
  if (p.weight === "") return p.isTime ? count : `${count} reps`;
  return `${p.weight} ${p.unit === "bricks" ? "br" : "kg"} × ${count}`;
}
