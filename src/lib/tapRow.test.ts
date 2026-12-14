import { describe, expect, it } from "vitest";
import {
  PAGE,
  REPS_ROW,
  SECONDS_ROW,
  formatPick,
  planMarks,
  repsFallback,
  rowCentre,
  rowValues,
  shiftCentre,
  visibleAround,
  weightRow,
} from "./tapRow";
import { seedForStep, type SeedExercise } from "./setSeed";

const ex = (over: Partial<SeedExercise> = {}): SeedExercise => ({
  measurement: "reps",
  repScheme: "fixed",
  repsMin: 12,
  repsMax: null,
  timeSeconds: null,
  targetWeight: null,
  ...over,
});

/** The reps row the runner draws for a set: what is picked, and what shows. */
function repsRow(seed: string, fallback = repsFallback(null)) {
  const centre = rowCentre(seed, fallback);
  const values = rowValues(REPS_ROW, [seed, centre]);
  return { centre, values, visible: visibleAround(values, centre) };
}

describe("the reps row (card ^kvfn1x)", () => {
  it("target 12: shows 10 11 [12] 13 14, with 12 picked", () => {
    const seed = seedForStep({ exercise: ex({ repsMin: 12 }) });
    expect(seed.reps).toBe("12");
    const row = repsRow(seed.reps);
    expect(row.centre).toBe("12");
    expect(row.visible).toEqual(["10", "11", "12", "13", "14"]);
  });

  it("did 7: one press of the left arrow brings 7 on screen", () => {
    const row = repsRow("12");
    const from = row.values.indexOf("12");
    const to = shiftCentre(from, -1, row.values.length);
    expect(row.values[to]).toBe("8");
    expect(visibleAround(row.values, row.values[to])).toEqual(["6", "7", "8", "9", "10"]);
  });

  it("an arrow keeps one number from before on screen, so the place isn't lost", () => {
    const row = repsRow("12");
    const before = visibleAround(row.values, "12");
    const after = visibleAround(row.values, row.values[shiftCentre(row.values.indexOf("12"), 1, row.values.length)]);
    expect(after).toEqual(["14", "15", "16", "17", "18"]);
    expect(before.filter((v) => after.includes(v))).toEqual(["14"]);
    expect(PAGE).toBe(4);
  });

  it("editing a set logged with 11: the middle is 11, not the target", () => {
    const seed = seedForStep({
      exercise: ex({ repsMin: 12 }),
      existing: { weight: null, reps: 11, timeSeconds: null },
    });
    expect(repsRow(seed.reps).centre).toBe("11");
    expect(repsRow(seed.reps).visible).toEqual(["9", "10", "11", "12", "13"]);
  });

  it("a range 10–15 opens on its top, every number in it marked", () => {
    const e = ex({ repScheme: "range", repsMin: 10, repsMax: 15 });
    const row = repsRow(seedForStep({ exercise: e }).reps);
    expect(row.centre).toBe("15");
    expect(row.visible).toEqual(["13", "14", "15", "16", "17"]);
    expect(planMarks(e, "reps")).toEqual(["10", "11", "12", "13", "14", "15"]);
  });

  it("to failure with a last time: opens on last time's reps, nothing marked", () => {
    const e = ex({ repScheme: "failure", repsMin: null });
    const seed = seedForStep({ exercise: e, previous: { weight: null, reps: 9, timeSeconds: null } });
    expect(repsRow(seed.reps).centre).toBe("9");
    expect(planMarks(e, "reps")).toEqual([]);
  });

  it("to failure with nothing to go on: nothing picked, opens on this session's last set", () => {
    const e = ex({ repScheme: "failure", repsMin: null });
    const seed = seedForStep({ exercise: e });
    expect(seed.reps).toBe("");
    expect(repsRow(seed.reps, repsFallback(8)).centre).toBe("8");
    expect(repsRow(seed.reps, repsFallback(null)).centre).toBe("10");
  });

  it("starts at 0 and runs to 60, and keeps a number past the end", () => {
    expect(rowValues(REPS_ROW, []).at(0)).toBe("0");
    expect(rowValues(REPS_ROW, []).at(-1)).toBe("60");
    const values = rowValues(REPS_ROW, ["70"]);
    expect(values.at(-1)).toBe("70");
    expect(visibleAround(values, "70")).toEqual(["59", "60", "70"]);
  });

  it("runs short at the low end instead of inventing numbers", () => {
    expect(repsRow("1").visible).toEqual(["0", "1", "2", "3"]);
  });

  it("an arrow stops at either end of the row", () => {
    expect(shiftCentre(2, -1, 61)).toBe(0);
    expect(shiftCentre(58, 1, 61)).toBe(60);
  });
});

describe("the time row", () => {
  it("a 45 s set steps by 5 s around 45", () => {
    const e = ex({ measurement: "time", repsMin: null, timeSeconds: 45 });
    const seed = seedForStep({ exercise: e });
    const values = rowValues(SECONDS_ROW, [seed.seconds]);
    expect(visibleAround(values, seed.seconds)).toEqual(["35", "40", "45", "50", "55"]);
    expect(planMarks(e, "seconds")).toEqual(["45"]);
  });

  it("keeps a logged time that is off the 5 s grid", () => {
    const values = rowValues(SECONDS_ROW, ["47"]);
    expect(visibleAround(values, "47")).toEqual(["40", "45", "47", "50", "55"]);
  });
});

describe("the weight row", () => {
  it("kg: ± 2.5 and ± 5 around the weight", () => {
    const values = rowValues(weightRow("kg"), ["60"]);
    expect(visibleAround(values, "60")).toEqual(["55", "57.5", "60", "62.5", "65"]);
  });

  it("opens on the plan's weight, else this session's last weight (the existing seed)", () => {
    expect(seedForStep({ exercise: ex({ targetWeight: 40 }), lastWeightThisSession: 35 }).weight).toBe("40");
    expect(seedForStep({ exercise: ex(), lastWeightThisSession: 35 }).weight).toBe("35");
  });

  it("editing a logged weight opens on it, even off the 2.5 grid", () => {
    const values = rowValues(weightRow("kg"), ["61"]);
    expect(visibleAround(values, "61")).toEqual(["57.5", "60", "61", "62.5", "65"]);
  });

  it("an off-grid weight it opened on stays put after picking another", () => {
    // The row keeps what it opened on (61) next to the live pick (62.5), so
    // the numbers after 61 don't all slide one place sideways on the tap.
    const opened = rowValues(weightRow("kg"), ["61"]);
    const afterPick = rowValues(weightRow("kg"), ["61", "62.5"]);
    expect(afterPick).toEqual(opened);
  });

  it("bricks step by one", () => {
    const values = rowValues(weightRow("bricks"), ["6"]);
    expect(visibleAround(values, "6")).toEqual(["4", "5", "6", "7", "8"]);
  });

  it("no weight (bodyweight) is the first value, shown as —", () => {
    const values = rowValues(weightRow("kg"), [""]);
    expect(values[0]).toBe("");
    expect(visibleAround(values, "")).toEqual(["", "2.5", "5"]);
  });

  it("marks the plan's weight", () => {
    expect(planMarks(ex({ targetWeight: 40 }), "weight")).toEqual(["40"]);
    expect(planMarks(ex(), "weight")).toEqual([]);
  });
});

describe("formatPick", () => {
  it("says what Log set will save", () => {
    expect(formatPick({ weight: "60", reps: "13", seconds: "", unit: "kg", isTime: false })).toBe("60 kg × 13");
    expect(formatPick({ weight: "", reps: "13", seconds: "", unit: "kg", isTime: false })).toBe("13 reps");
    expect(formatPick({ weight: "6", reps: "8", seconds: "", unit: "bricks", isTime: false })).toBe("6 br × 8");
    expect(formatPick({ weight: "", reps: "", seconds: "45", unit: "kg", isTime: true })).toBe("45s");
    expect(formatPick({ weight: "10", reps: "", seconds: "90", unit: "kg", isTime: true })).toBe("10 kg × 1m30");
  });

  it("is empty when the count is still to be picked", () => {
    expect(formatPick({ weight: "60", reps: "", seconds: "", unit: "kg", isTime: false })).toBe("");
  });
});
