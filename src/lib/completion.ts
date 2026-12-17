// "Did I do what the plan asked?" as a single number.
//
// Each set is measured as work: the kilos the plan asked you to move against
// the kilos you actually moved. Summing work rather than averaging per-set
// scores means skipping a heavy compound costs more than skipping a light
// isolation, and beating your targets pushes the figure past 100% — which is
// the signal that the plan has gone stale and wants raising.
//
// Everything is compared like with like, and a weighted set is always volume —
// weight × reps — so a heavier set with fewer reps is not scored as less work.
// The weight a set is measured against is the plan's target weight, or, when
// the plan has none, the weight that set was done at last session (what the
// runner pre-fills). Only with neither is a set scored on reps alone: logging
// 20 kg against nothing would otherwise read as 2000%. A timed exercise is
// scored on seconds, and a set to failure not at all — there is no target to
// fall short of.

import { targetReps, type SeedExercise } from "./setSeed";

export type CompletionExercise = SeedExercise & { sets: number };

export type CompletionLog = {
  setNumber: number;
  weight: number | null;
  reps: number | null;
  timeSeconds: number | null;
};

export type Completion = {
  planned: number;
  actual: number;
  /** Rounded, uncapped. Null when the session had nothing measurable in it. */
  percent: number | null;
  scoredSets: number;
  /** Sets that had a target and no log — skipped, or never got to. */
  skippedSets: number;
  abovePlan: boolean;
};

/**
 * The weight a set with no target weight is measured against: the same set
 * last session, or — for a set that didn't exist last time — the heaviest set
 * of that exercise last session. Null when there is nothing to go on.
 */
export function referenceWeight(
  setNumber: number,
  previous: readonly CompletionLog[] | undefined,
): number | null {
  if (!previous?.length) return null;
  const same = previous.find((l) => l.setNumber === setNumber)?.weight;
  if (same != null && same > 0) return same;
  const weights = previous.map((l) => l.weight ?? 0).filter((w) => w > 0);
  return weights.length ? Math.max(...weights) : null;
}

/**
 * Planned vs actual work for one set, or null when the set can't be scored.
 * `log` is undefined for a set that was never logged. `previous` is last
 * session's logs for the same exercise, used only when the plan sets no weight.
 */
export function setWork(
  exercise: CompletionExercise,
  log: CompletionLog | undefined,
  previous?: readonly CompletionLog[],
  setNumber: number = log?.setNumber ?? 1,
): { planned: number; actual: number } | null {
  if (exercise.measurement === "time") {
    const target = exercise.timeSeconds;
    if (target == null || target <= 0) return null;
    return { planned: target, actual: log?.timeSeconds ?? 0 };
  }

  const reps = targetReps(exercise);
  if (reps == null || reps <= 0) return null; // to failure, or no target set

  const target =
    exercise.targetWeight != null && exercise.targetWeight > 0
      ? exercise.targetWeight
      : referenceWeight(setNumber, previous);
  if (target == null) {
    return { planned: reps, actual: log?.reps ?? 0 };
  }
  // A set logged without a weight still recorded its reps; assume the weight
  // it was measured against rather than scoring the whole set as nothing.
  const weight = log ? (log.weight ?? target) : 0;
  return {
    planned: target * reps,
    actual: weight * (log?.reps ?? 0),
  };
}

export type SetCompletion = {
  setNumber: number;
  /** The set as logged; undefined for a planned set that was never done. */
  log: CompletionLog | undefined;
  planned: number;
  actual: number;
  /** Rounded, uncapped. Null for a set that isn't scored: to failure, no target, or past the plan's sets. */
  percent: number | null;
};

export type ExerciseCompletion = {
  planned: number;
  actual: number;
  /** Rounded, uncapped. Null when none of its sets can be scored. */
  percent: number | null;
  /** Every planned set, and any logged past the plan, in order. */
  sets: SetCompletion[];
};

/**
 * One exercise broken down set by set, by the same rule as the session figure:
 * its percentage is the work done against the work asked for across its sets,
 * so the exercises add up to the session and the sets add up to the exercise.
 * A planned set never done counts as 0%. A set logged past the plan's sets is
 * listed but not scored, as the session figure doesn't count it either.
 */
export function exerciseCompletion(
  exercise: CompletionExercise,
  logs: readonly CompletionLog[],
  previous?: readonly CompletionLog[],
): ExerciseCompletion {
  const bySet = new Map(logs.map((l) => [l.setNumber, l]));
  const last = Math.max(exercise.sets, ...logs.map((l) => l.setNumber));
  let planned = 0;
  let actual = 0;
  const sets: SetCompletion[] = [];
  for (let n = 1; n <= last; n++) {
    const log = bySet.get(n);
    if (n > exercise.sets && !log) continue;
    const work = n <= exercise.sets ? setWork(exercise, log, previous, n) : null;
    if (work) {
      planned += work.planned;
      actual += work.actual;
    }
    sets.push({
      setNumber: n,
      log,
      planned: work?.planned ?? 0,
      actual: work?.actual ?? 0,
      percent: work ? percentOf(work.planned, work.actual) : null,
    });
  }
  return { planned, actual, percent: percentOf(planned, actual), sets };
}

/** Roll a session's exercises up into one completion figure. */
export function completionOf(
  items: {
    exercise: CompletionExercise;
    logs: CompletionLog[];
    /** Last session's logs for this exercise, for exercises with no target weight. */
    previous?: CompletionLog[];
  }[],
): Completion {
  let planned = 0;
  let actual = 0;
  let scoredSets = 0;
  let skippedSets = 0;

  for (const { exercise, logs, previous } of items) {
    const done = exerciseCompletion(exercise, logs, previous);
    planned += done.planned;
    actual += done.actual;
    for (const s of done.sets) {
      if (s.percent == null) continue;
      scoredSets++;
      if (!s.log) skippedSets++;
    }
  }

  const percent = planned > 0 ? Math.round((actual / planned) * 100) : null;
  return { planned, actual, percent, scoredSets, skippedSets, abovePlan: (percent ?? 0) > 100 };
}

/** The same figure from already-summed work, for all-time and trends. */
export function percentOf(planned: number, actual: number): number | null {
  return planned > 0 ? Math.round((actual / planned) * 100) : null;
}
