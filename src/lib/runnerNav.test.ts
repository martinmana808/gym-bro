import { describe, expect, it } from "vitest";
import {
  afterCorrection,
  firstOpen,
  nextOpen,
  openKeys,
  resumePoint,
  withSaved,
} from "./runnerNav";

// Four plain exercises, two sets each, in the order the runner walks them.
const order: readonly string[] = ["e1#1", "e1#2", "e2#1", "e2#2", "e3#1", "e3#2", "e4#1", "e4#2"];
const NONE = new Set<string>();
const logged = (...keys: string[]) => new Map(keys.map((k) => [k, { reps: 10 }]));
const allOf = (...exercises: string[]) =>
  order.filter((k) => exercises.some((e) => k.startsWith(`${e}#`)));

describe("after correcting a set that was already done", () => {
  it("goes back to the set he was on (1–3 done, 4 in progress: edit 1 → 4)", () => {
    const done = logged(...allOf("e1", "e2", "e3"), "e4#1");
    // He was on e4 set 2 when he opened the grid; the place to come back to.
    const returnTo = resumePoint("e4#2", done, NONE);
    expect(returnTo).toBe("e4#2");
    // He fixes e1 set 1. The next set in the list (e1#2) is done too, so
    // "the next one" would be wrong; he goes back to e4#2.
    const saved = withSaved(done, NONE, "e1#1", { reps: 12 });
    expect(saved.correction).toBe(true);
    expect(order[afterCorrection(order, saved.logged, saved.skipped, returnTo)]).toBe("e4#2");
  });

  it("with nothing in progress, goes to the first unfinished set (1, 2, 4 done, 3 not: edit 1 → 3)", () => {
    const done = logged(...allOf("e1", "e2", "e4"));
    // He opened the grid from a set that was already done: nothing in progress.
    expect(resumePoint("e4#2", done, NONE)).toBeNull();
    const saved = withSaved(done, NONE, "e1#2", { reps: 8 });
    expect(order[afterCorrection(order, saved.logged, saved.skipped, null)]).toBe("e3#1");
  });

  it("skips everything already complete on the way to the first unfinished set", () => {
    const done = logged(...allOf("e1", "e2"), "e3#1");
    const saved = withSaved(done, NONE, "e2#2", { reps: 8 });
    expect(order[afterCorrection(order, saved.logged, saved.skipped, null)]).toBe("e3#2");
  });

  it("with everything done, goes to the finish screen instead of another set (all done: edit 2)", () => {
    const done = logged(...order);
    expect(resumePoint("e4#2", done, NONE)).toBeNull();
    const saved = withSaved(done, NONE, "e2#1", { reps: 9 });
    expect(afterCorrection(order, saved.logged, saved.skipped, null)).toBe(-1);
  });

  it("falls back to the first unfinished set if the one he was on has been settled since", () => {
    const done = logged(...allOf("e1", "e2"));
    const skipped = new Set(["e3#1"]);
    expect(order[afterCorrection(order, done, skipped, "e3#1")]).toBe("e3#2");
  });

  it("counts a skipped set as decided, the same as the runner does", () => {
    const done = logged(...allOf("e1", "e2", "e4"));
    const skipped = new Set(allOf("e3"));
    expect(afterCorrection(order, done, skipped, null)).toBe(-1);
  });
});

describe("a correction never changes the order or reopens anything", () => {
  it("keeps the same sets open, the same sets done, in the same order", () => {
    const done = logged(...allOf("e1", "e2", "e4"));
    const skipped = new Set(["e3#2"]);
    const before = {
      open: openKeys(order, done, skipped),
      keys: [...done.keys()],
      skipped: [...skipped],
    };
    const orderBefore = [...order];

    const saved = withSaved(done, skipped, "e2#1", { reps: 4 });

    expect(saved.correction).toBe(true);
    expect(openKeys(order, saved.logged, saved.skipped)).toEqual(before.open);
    expect([...saved.logged.keys()]).toEqual(before.keys);
    expect([...saved.skipped]).toEqual(before.skipped);
    expect(saved.logged.get("e2#1")).toEqual({ reps: 4 });
    expect([...order]).toEqual(orderBefore);
    // The inputs are left alone: the runner's state only changes by setState.
    expect(done.get("e2#1")).toEqual({ reps: 10 });
  });

  it("a new set is not a correction, and logging a skipped set takes the skip back", () => {
    const done = logged("e1#1");
    const skipped = new Set(["e1#2"]);
    const fresh = withSaved(done, skipped, "e2#1", { reps: 10 });
    expect(fresh.correction).toBe(false);
    const unskipped = withSaved(done, skipped, "e1#2", { reps: 10 });
    expect(unskipped.correction).toBe(false);
    expect(unskipped.skipped.has("e1#2")).toBe(false);
    expect(skipped.has("e1#2")).toBe(true);
  });
});

describe("after a new set or a skip", () => {
  it("moves on to the next set still open, stepping over ones already done", () => {
    // e2 was done out of order earlier; finishing e1 goes to e3, not e2.
    const done = logged(...allOf("e1", "e2"));
    expect(order[nextOpen(order, done, NONE, order.indexOf("e1#2"))]).toBe("e3#1");
  });

  it("wraps round to an earlier open set once the end is reached", () => {
    const done = logged(...allOf("e1", "e3", "e4"));
    expect(order[nextOpen(order, done, NONE, order.indexOf("e4#2"))]).toBe("e2#1");
  });

  it("reports nothing left when every set is settled", () => {
    expect(nextOpen(order, logged(...order), NONE, order.length - 1)).toBe(-1);
  });
});

describe("firstOpen and resumePoint", () => {
  it("finds where a session resumes", () => {
    expect(order[firstOpen(order, logged("e1#1"), new Set(["e1#2"]))]).toBe("e2#1");
    expect(firstOpen(order, logged(...order), NONE)).toBe(-1);
  });

  it("only remembers a set worth coming back to", () => {
    expect(resumePoint(null, NONE, NONE)).toBeNull();
    expect(resumePoint("e1#1", NONE, new Set(["e1#1"]))).toBeNull();
    expect(resumePoint("e1#1", NONE, NONE)).toBe("e1#1");
  });
});
