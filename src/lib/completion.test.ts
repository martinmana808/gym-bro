import { describe, expect, it } from "vitest";
import { completionOf, exerciseCompletion, setWork, type CompletionExercise } from "./completion";

const ex = (over: Partial<CompletionExercise> = {}): CompletionExercise => ({
  sets: 3,
  measurement: "reps",
  repScheme: "fixed",
  repsMin: 10,
  repsMax: null,
  timeSeconds: null,
  targetWeight: 40,
  ...over,
});

const log = (setNumber: number, weight: number | null, reps: number | null) => ({
  setNumber,
  weight,
  reps,
  timeSeconds: null,
});

describe("setWork", () => {
  it("measures a weighted set as kilos moved", () => {
    expect(setWork(ex(), log(1, 40, 10))).toEqual({ planned: 400, actual: 400 });
  });

  it("counts a shortfall in either reps or weight", () => {
    expect(setWork(ex(), log(1, 40, 5))).toEqual({ planned: 400, actual: 200 });
    expect(setWork(ex(), log(1, 20, 10))).toEqual({ planned: 400, actual: 200 });
  });

  it("lets you go above the plan", () => {
    expect(setWork(ex(), log(1, 50, 10))).toEqual({ planned: 400, actual: 500 });
  });

  it("scores a missing set as nothing done, but still expected", () => {
    expect(setWork(ex(), undefined)).toEqual({ planned: 400, actual: 0 });
  });

  // Logging 20 kg against an exercise with no target weight would otherwise
  // read as 2000% — compare only what the plan actually asked for.
  it("ignores weight when the exercise has no weight target", () => {
    expect(setWork(ex({ targetWeight: null }), log(1, 20, 10))).toEqual({
      planned: 10,
      actual: 10,
    });
  });

  it("assumes the target weight when a weighted set recorded none", () => {
    expect(setWork(ex(), log(1, null, 5))).toEqual({ planned: 400, actual: 200 });
  });

  it("aims at the top of a rep range", () => {
    const e = ex({ repScheme: "range", repsMin: 8, repsMax: 12 });
    expect(setWork(e, log(1, 40, 12))).toEqual({ planned: 480, actual: 480 });
  });

  it("compares seconds for a timed exercise", () => {
    const e = ex({ measurement: "time", repsMin: null, timeSeconds: 60, targetWeight: null });
    expect(setWork(e, { setNumber: 1, weight: null, reps: null, timeSeconds: 45 })).toEqual({
      planned: 60,
      actual: 45,
    });
  });

  it("cannot score a set to failure, which has no target", () => {
    expect(setWork(ex({ repScheme: "failure", repsMin: null }), log(1, 40, 12))).toBeNull();
  });
});

describe("completionOf", () => {
  it("is null when nothing can be scored", () => {
    const r = completionOf([{ exercise: ex({ repScheme: "failure", repsMin: null }), logs: [] }]);
    expect(r.percent).toBeNull();
    expect(r.scoredSets).toBe(0);
  });

  it("is 100% for a session done exactly to plan", () => {
    const r = completionOf([
      { exercise: ex(), logs: [log(1, 40, 10), log(2, 40, 10), log(3, 40, 10)] },
    ]);
    expect(r.percent).toBe(100);
    expect(r.scoredSets).toBe(3);
    expect(r.skippedSets).toBe(0);
  });

  it("drops when a whole exercise is skipped", () => {
    const r = completionOf([
      { exercise: ex(), logs: [log(1, 40, 10), log(2, 40, 10), log(3, 40, 10)] },
      { exercise: ex(), logs: [] },
    ]);
    expect(r.percent).toBe(50);
    expect(r.skippedSets).toBe(3);
  });

  it("goes above 100 when you beat the plan", () => {
    const r = completionOf([
      { exercise: ex({ sets: 1 }), logs: [log(1, 50, 10)] },
    ]);
    expect(r.percent).toBe(125);
    expect(r.abovePlan).toBe(true);
  });

  it("weights heavy work more than light work", () => {
    // Skipping the heavy exercise costs more than skipping the light one.
    const heavy = ex({ sets: 1, targetWeight: 100 });
    const light = ex({ sets: 1, targetWeight: 10 });
    const skippedHeavy = completionOf([
      { exercise: heavy, logs: [] },
      { exercise: light, logs: [log(1, 10, 10)] },
    ]);
    const skippedLight = completionOf([
      { exercise: heavy, logs: [log(1, 100, 10)] },
      { exercise: light, logs: [] },
    ]);
    expect(skippedHeavy.percent).toBeLessThan(skippedLight.percent!);
  });

  it("leaves sets to failure out of the sum entirely", () => {
    const r = completionOf([
      { exercise: ex({ sets: 1 }), logs: [log(1, 20, 10)] }, // half
      { exercise: ex({ sets: 1, repScheme: "failure", repsMin: null }), logs: [log(1, 99, 99)] },
    ]);
    expect(r.percent).toBe(50);
    expect(r.scoredSets).toBe(1);
  });

  it("adds up across sessions for an all-time figure", () => {
    const a = completionOf([{ exercise: ex({ sets: 1 }), logs: [log(1, 40, 10)] }]);
    const b = completionOf([{ exercise: ex({ sets: 1 }), logs: [log(1, 20, 10)] }]);
    expect(a.planned + b.planned).toBe(800);
    expect(a.actual + b.actual).toBe(600);
  });
});

describe("volume when the plan sets no weight", () => {
  const noTarget = (over: Partial<CompletionExercise> = {}) => ex({ targetWeight: null, ...over });
  const lastTime = [log(1, 40, 10), log(2, 40, 10), log(3, 40, 10)];

  it("measures against last session's weight for the same set", () => {
    expect(setWork(noTarget(), log(1, 40, 10), lastTime)).toEqual({ planned: 400, actual: 400 });
  });

  it("doesn't score a heavier set with fewer reps as less work", () => {
    // 50 kg × 9 is more work than 40 kg × 10, though it is one rep fewer.
    const heavier = setWork(noTarget(), log(1, 50, 9), lastTime)!;
    expect(heavier).toEqual({ planned: 400, actual: 450 });
    expect(heavier.actual).toBeGreaterThan(heavier.planned);
  });

  it("does score a lighter set with the same reps as less work", () => {
    expect(setWork(noTarget(), log(1, 30, 10), lastTime)).toEqual({ planned: 400, actual: 300 });
  });

  it("uses last session's heaviest set for a set that didn't exist last time", () => {
    const prev = [log(1, 40, 10), log(2, 45, 8)];
    expect(setWork(noTarget({ sets: 4 }), log(4, 45, 10), prev, 4)).toEqual({
      planned: 450,
      actual: 450,
    });
  });

  it("assumes last time's weight when today's set recorded none", () => {
    expect(setWork(noTarget(), log(1, null, 8), lastTime)).toEqual({ planned: 400, actual: 320 });
  });

  it("falls back to reps when there is no weight to go on at all", () => {
    expect(setWork(noTarget(), log(1, 20, 10), [])).toEqual({ planned: 10, actual: 10 });
    expect(setWork(noTarget(), log(1, 20, 10), [log(1, null, 12)])).toEqual({
      planned: 10,
      actual: 10,
    });
  });

  it("still prefers the plan's target weight over last time's", () => {
    expect(setWork(ex({ targetWeight: 50 }), log(1, 50, 10), lastTime)).toEqual({
      planned: 500,
      actual: 500,
    });
  });

  it("turns a reps-only 102% into the drop it really was", () => {
    // Same exercise, no target weight. Last time 3 × 10 @ 40 kg. Today he
    // squeezed out an extra rep on the last two sets but at 30 kg — reps say
    // 107%, the work says 80%.
    const today = [log(1, 30, 10), log(2, 30, 11), log(3, 30, 11)];
    const reps = completionOf([{ exercise: noTarget(), logs: today }]);
    expect(reps.percent).toBe(107);
    const volume = completionOf([{ exercise: noTarget(), logs: today, previous: lastTime }]);
    expect(volume.percent).toBe(80);
  });

  it("goes above 100 for heavier sets with fewer reps", () => {
    const today = [log(1, 50, 9), log(2, 50, 9), log(3, 50, 8)];
    const r = completionOf([{ exercise: noTarget(), logs: today, previous: lastTime }]);
    expect(r.percent).toBe(108); // 1300 / 1200
    expect(r.abovePlan).toBe(true);
  });

  it("still counts a skipped set as planned work not done", () => {
    const r = completionOf([
      { exercise: noTarget(), logs: [log(1, 40, 10), log(2, 40, 10)], previous: lastTime },
    ]);
    expect(r.percent).toBe(67);
    expect(r.skippedSets).toBe(1);
  });
});

describe("exerciseCompletion", () => {
  it("gives each set and the exercise their own percentage", () => {
    const done = exerciseCompletion(ex(), [log(1, 40, 12), log(2, 40, 10), log(3, 40, 8)]);
    expect(done.sets.map((s) => s.percent)).toEqual([120, 100, 80]);
    expect(done.percent).toBe(100);
  });

  it("weighs the exercise by work, not by averaging its sets", () => {
    // 40×10 = 400 planned per set; 400 + 200 + 0 done of 1200.
    const done = exerciseCompletion(ex(), [log(1, 40, 10), log(2, 20, 10)]);
    expect(done.sets.map((s) => s.percent)).toEqual([100, 50, 0]);
    expect(done.percent).toBe(50);
  });

  it("lists a set never done at 0%, with no log", () => {
    const done = exerciseCompletion(ex(), [log(1, 40, 10)]);
    expect(done.sets[2]).toMatchObject({ setNumber: 3, log: undefined, percent: 0 });
  });

  it("lists a set past the plan but doesn't score it, like the session figure", () => {
    const done = exerciseCompletion(ex({ sets: 1 }), [log(1, 40, 10), log(2, 40, 10)]);
    expect(done.sets.map((s) => s.percent)).toEqual([100, null]);
    expect(done.percent).toBe(100);
  });

  it("measures against last session's weight when the plan sets none", () => {
    const previous = [log(1, 50, 10), log(2, 50, 10)];
    const done = exerciseCompletion(
      ex({ sets: 2, targetWeight: null }),
      [log(1, 60, 10), log(2, 50, 8)],
      previous,
    );
    expect(done.sets.map((s) => s.percent)).toEqual([120, 80]);
    expect(done.percent).toBe(100);
  });

  it("has no percentage for an exercise to failure", () => {
    const done = exerciseCompletion(ex({ repScheme: "failure", repsMin: null }), [log(1, 40, 15)]);
    expect(done.percent).toBeNull();
    expect(done.sets.every((s) => s.percent == null)).toBe(true);
  });

  it("adds up to the session figure", () => {
    const items = [
      { exercise: ex(), logs: [log(1, 40, 12), log(2, 40, 10)] },
      { exercise: ex({ targetWeight: 100, sets: 2 }), logs: [log(1, 90, 10), log(2, 100, 10)] },
    ];
    const parts = items.map((i) => exerciseCompletion(i.exercise, i.logs));
    const planned = parts.reduce((s, p) => s + p.planned, 0);
    const actual = parts.reduce((s, p) => s + p.actual, 0);
    expect(completionOf(items).percent).toBe(Math.round((actual / planned) * 100));
  });
});
