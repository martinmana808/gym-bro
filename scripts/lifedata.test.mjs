import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  appendBlocks,
  blockFor,
  doneLines,
  load,
  setLines,
  targetOf,
  kg,
  muscleFields,
  noteLines,
  blocksToAppend,
  dayStart,
  lastBlockFor,
  lifeDate,
  localTime,
  minutesOf,
  parseBlocks,
  percent,
  recentDays,
  sessionFields,
  skipLines,
  candidatesFor,
  due,
  planNext,
  readState,
  runLive,
  liveCheck,
  activeEnd,
  activeMinutes,
  statusPayload,
  reportStatus,
  failureLine,
  recoveryLine,
  LEFT_OPEN_AFTER_MS,
  SLEPT_AFTER_MS,
  IDLE_EVERY_MS,
  NIGHTLY_DAYS,
  RETRY_EVERY_MS,
  WATCH_EVERY_MS,
} from "./lifedata.mjs";

// Buenos Aires is UTC-3, so 23:00Z is 20:00 the same evening.
const at = (iso) => new Date(iso);

const session = (over = {}) => ({
  program: "Pequeño Putarraco",
  day: "Day 2",
  startedAt: at("2026-11-12T23:58:59Z"), // 20:58 in Buenos Aires
  endedAt: at("2026-11-13T00:55:49Z"), // 21:55
  pausedMs: 0,
  finished: true,
  logged: 23,
  planned: 26,
  reps: 262,
  volume: 8280.5,
  note: null,
  exercises: [],
  ...over,
});

// The divider he writes above a group of exercises in the app, exactly as his
// own programme has them. "Cinta de correr" sits under none on purpose.
const SECTIONS = {
  "Press plano": "Pecho",
  "Peck deck": "Pecho",
  "Remo alto": "Espalda",
  "Dominadas neutras": "Espalda",
  "Vuelos laterales": "Hombros",
  "Face pulls": "Hombros",
  "Sentadillas libres": "Piernas",
  "Camilla de isquio": "Piernas",
  "Sillon de abductores (abrir)": "Piernas",
};

const ex = (name, sets, logged, over = {}) => ({
  name,
  section: SECTIONS[name] ?? null,
  sets,
  logged,
  reps: logged * 10,
  volume: logged * 100,
  unit: "kg",
  maxWeight: 20,
  measurement: "reps",
  repScheme: "fixed",
  repsMin: 10,
  repsMax: null,
  planTimeSeconds: null,
  targetWeight: null,
  note: null,
  sets_: [],
  ...over,
});

// A logged row, as set_logs holds it.
const set = (setNumber, over = {}) => ({
  setNumber,
  weight: 40,
  reps: 10,
  timeSeconds: null,
  hitTarget: false,
  skipped: false,
  loggedAt: at("2026-11-12T23:00:00Z"), // 20:00
  ...over,
});

describe("the 04:00 day", () => {
  it("puts a workout after midnight on the day before", () => {
    expect(lifeDate(at("2026-11-13T04:00:00Z"))).toBe("2026-11-12"); // 01:00 local
    expect(lifeDate(at("2026-11-13T06:59:00Z"))).toBe("2026-11-12"); // 03:59 local
  });

  it("starts the new day at 04:00 local", () => {
    expect(lifeDate(at("2026-11-13T07:00:00Z"))).toBe("2026-11-13"); // 04:00 local
    expect(lifeDate(at("2026-11-13T08:00:00Z"))).toBe("2026-11-13"); // 05:00 local
  });

  it("keeps an evening workout on its own date", () => {
    expect(lifeDate(at("2026-11-12T23:58:59Z"))).toBe("2026-11-12");
  });

  it("reports the real wall clock, not the shifted one", () => {
    expect(localTime(at("2026-11-12T23:58:59Z"))).toBe("20:58");
    expect(localTime(at("2026-11-13T04:00:00Z"))).toBe("01:00");
  });

  it("knows when a day begins", () => {
    expect(dayStart("2026-11-13").toISOString()).toBe("2026-11-13T07:00:00.000Z");
  });

  it("never offers to write the day that is still open", () => {
    // 12:00 in Buenos Aires on the 24th: the 24th is still being lived.
    const days = recentDays(at("2026-11-24T15:00:00Z"), 8);
    expect(days).toEqual([
      "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19",
      "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23",
    ]);
  });

  it("counts the early hours as still yesterday when it runs at 04:05", () => {
    // 04:05 on the 24th closes the 23rd, which is the day it must write.
    const days = recentDays(at("2026-11-24T07:05:00Z"), 1);
    expect(days).toEqual(["2026-11-23"]);
  });
});

describe("the summary line", () => {
  it("uses Martin's fields, in his order", () => {
    expect(sessionFields(session({ exercises: [ex("Remo alto", 3, 3)] }))).toEqual([
      "workout: Pequeño Putarraco",
      "day: Day 2",
      "at: 20:58",
      "duration: 57min",
      "done: 88%",
      "sets: 23/26",
      "reps: 262",
      "volume: 8,281kg",
      "muscles: Espalda",
      "ended: 21:55",
    ]);
  });

  it("groups kilos the way he writes them", () => {
    expect(kg(8450)).toBe("8,450kg");
    expect(kg(1957.5)).toBe("1,958kg");
    expect(kg(0)).toBe("0kg");
    expect(kg(null)).toBe("0kg");
  });

  it("does not count paused time as training", () => {
    const fields = sessionFields(session({ pausedMs: 10 * 60_000 }));
    expect(fields).toContain("duration: 47min");
  });

  it("says so when the session was never finished", () => {
    expect(sessionFields(session({ finished: false }))).toContain("status: unfinished");
    expect(sessionFields(session())).not.toContain("status: unfinished");
  });

  it("rounds completion the way his example does", () => {
    expect(percent(16, 18)).toBe(89);
    expect(percent(27, 27)).toBe(100);
  });

  it("never divides by a plan with nothing in it", () => {
    expect(percent(0, 0)).toBe(0);
  });

  it("rounds a duration to the nearest minute and never goes negative", () => {
    expect(minutesOf(3_810_000)).toBe(64);
    expect(minutesOf(-5)).toBe(0);
  });
});

describe("the skipped lines", () => {
  it("names an exercise that got nothing at all", () => {
    expect(skipLines([ex("Face pulls", 3, 0)])).toEqual(["skipped exercise: Face pulls (3 sets)"]);
  });

  it("counts the sets missing from one that got some", () => {
    expect(skipLines([ex("Lateral raise", 4, 2)])).toEqual(["skipped sets: Lateral raise 2 of 4"]);
  });

  it("says one set, not one sets", () => {
    expect(skipLines([ex("Plancha", 1, 0)])).toEqual(["skipped exercise: Plancha (1 set)"]);
  });

  it("stays quiet about an exercise that was done in full", () => {
    expect(skipLines([ex("Remo alto", 3, 3)])).toEqual([]);
  });

  it("ignores extra sets logged beyond the plan", () => {
    expect(skipLines([ex("Remo alto", 3, 4)])).toEqual([]);
  });
});

describe("the done lines", () => {
  const line = (e) => doneLines([e])[0].line;

  it("gives an exercise its sets, reps and kilos", () => {
    expect(line(ex("Remo alto", 3, 3, { reps: 27, volume: 1957.5 }))).toBe(
      "done: Remo alto · 3 sets · 27 reps · 1,958kg · target: 3 × 10 reps",
    );
  });

  it("says one set, not one sets", () => {
    expect(line(ex("Plancha", 1, 1, { reps: 8, volume: 0, repsMin: 8 }))).toBe(
      "done: Plancha · 1 set · 8 reps · 0kg · target: 1 × 8 reps",
    );
  });

  it("leaves a bodyweight exercise at zero kilos, with nothing else to say", () => {
    expect(
      line(ex("Dominadas neutras", 3, 3, { reps: 24, volume: 0, maxWeight: null, repsMin: 8 })),
    ).toBe("done: Dominadas neutras · 3 sets · 24 reps · 0kg · target: 3 × 8 reps");
  });

  it("carries the setting a machine was on when its unit is not kilos", () => {
    expect(
      line(ex("Peck deck", 3, 3, { reps: 45, volume: 0, unit: "bricks", maxWeight: 6, repsMin: 15 })),
    ).toBe("done: Peck deck · 3 sets · 45 reps · 0kg · load: 6 bricks · target: 3 × 15 reps");
  });

  it("says nothing about an exercise he never logged", () => {
    expect(doneLines([ex("Remo alto", 3, 0)])).toEqual([]);
  });
});

describe("the target the plan set", () => {
  it("reads a fixed rep count", () => {
    expect(targetOf(ex("Remo alto", 3, 3, { repsMin: 10 }))).toBe("10 reps");
  });

  it("reads a range", () => {
    expect(
      targetOf(ex("Camilla de isquio", 3, 3, { repScheme: "range", repsMin: 10, repsMax: 15 })),
    ).toBe("10–15 reps");
  });

  it("reads to failure", () => {
    expect(targetOf(ex("Remo alto", 3, 3, { repScheme: "failure", repsMin: null }))).toBe(
      "to failure",
    );
  });

  it("reads a timed exercise in seconds", () => {
    expect(
      targetOf(ex("Plancha", 3, 3, { measurement: "time", planTimeSeconds: 45 })),
    ).toBe("45s");
  });

  it("adds the target weight in the unit it was set in", () => {
    expect(targetOf(ex("Remo alto", 3, 3, { targetWeight: 45 }))).toBe("10 reps @ 45kg");
    expect(
      targetOf(ex("Peck deck", 3, 3, { unit: "bricks", targetWeight: 6 })),
    ).toBe("10 reps @ 6 bricks");
  });

  it("says nothing when the plan set nothing", () => {
    expect(targetOf(ex("Remo alto", 3, 3, { repsMin: null }))).toBeNull();
    expect(load(null, "kg")).toBeNull();
  });
});

describe("the set lines", () => {
  it("is one line per row, weight by reps, with the minute he logged it", () => {
    expect(
      setLines(ex("Remo alto", 2, 2, { sets_: [set(1), set(2, { weight: 45, reps: 8 })] })),
    ).toEqual(["set 1 · 40kg × 10 reps · 20:00", "set 2 · 45kg × 8 reps · 20:00"]);
  });

  it("leaves the weight out of a bodyweight set", () => {
    expect(setLines(ex("Dominadas neutras", 1, 1, { sets_: [set(1, { weight: null, reps: 5 })] })))
      .toEqual(["set 1 · 5 reps · 20:00"]);
  });

  it("keeps a machine's own unit", () => {
    expect(
      setLines(ex("Peck deck", 1, 1, { unit: "bricks", sets_: [set(1, { weight: 6, reps: 15 })] })),
    ).toEqual(["set 1 · 6 bricks × 15 reps · 20:00"]);
  });

  it("shows a timed set in seconds", () => {
    expect(
      setLines(ex("Plancha", 1, 1, { sets_: [set(1, { weight: null, reps: null, timeSeconds: 45 })] })),
    ).toEqual(["set 1 · 45s · 20:00"]);
  });

  it("keeps the real reps and marks the ones that hit the target", () => {
    expect(setLines(ex("Remo alto", 1, 1, { sets_: [set(1, { hitTarget: true })] }))).toEqual([
      "set 1 · 40kg × 10 reps · target hit · 20:00",
    ]);
  });

  it("says a set he tapped skip on was skipped, not that it was work", () => {
    expect(
      setLines(ex("Remo alto", 1, 1, { sets_: [set(1, { skipped: true, hitTarget: true })] })),
    ).toEqual(["set 1 · skipped · 20:00"]);
  });

  it("numbers a planned set he never reached, so you can see where he stopped", () => {
    expect(setLines(ex("Remo alto", 3, 2, { sets_: [set(1), set(2)] }))).toEqual([
      "set 1 · 40kg × 10 reps · 20:00",
      "set 2 · 40kg × 10 reps · 20:00",
      "set 3 · not logged",
    ]);
  });

  it("still lists a set logged beyond the plan", () => {
    expect(setLines(ex("Remo alto", 1, 2, { sets_: [set(1), set(2)] }))).toHaveLength(2);
  });

  it("keeps a row with no rep count as the zero it really is", () => {
    expect(setLines(ex("Camilla de isquio", 1, 1, { sets_: [set(1, { weight: 15, reps: 0 })] })))
      .toEqual(["set 1 · 15kg × 0 reps · 20:00"]);
  });

  it("still prints an old per-exercise note last, for a database not yet migrated", () => {
    expect(
      setLines(ex("Sentadillas libres", 1, 1, { sets_: [set(1)], note: "Smith" })),
    ).toEqual(["set 1 · 40kg × 10 reps · 20:00", "note: Smith"]);
  });
});

describe("per-set notes", () => {
  // Tino's example: flat bench taken so set 1 went incline, nothing on set 2,
  // set 3 was hard.
  const tino = () =>
    ex("Press plano", 3, 3, {
      sets_: [set(1), set(2), set(3, { reps: 8 })],
      notes_: [
        { setNumber: 1, note: "incline" },
        { setNumber: 3, note: "it was hard" },
      ],
    });

  it("puts each note on its own set's line, and leaves a set with none alone", () => {
    expect(setLines(tino())).toEqual([
      "set 1 · 40kg × 10 reps · 20:00 · note: incline",
      "set 2 · 40kg × 10 reps · 20:00",
      "set 3 · 40kg × 8 reps · 20:00 · note: it was hard",
    ]);
  });

  it("adds nothing for an empty note", () => {
    expect(
      setLines(ex("Remo alto", 1, 1, { sets_: [set(1)], notes_: [{ setNumber: 1, note: "  " }] })),
    ).toEqual(["set 1 · 40kg × 10 reps · 20:00"]);
  });

  it("keeps a note on a set he didn't get to", () => {
    expect(
      setLines(
        ex("Remo alto", 2, 1, { sets_: [set(1)], notes_: [{ setNumber: 2, note: "shoulder" }] }),
      ),
    ).toEqual(["set 1 · 40kg × 10 reps · 20:00", "set 2 · not logged · note: shoulder"]);
  });

  it("keeps a note on a skipped set", () => {
    expect(
      setLines(
        ex("Remo alto", 1, 0, {
          sets_: [set(1, { skipped: true })],
          notes_: [{ setNumber: 1, note: "machine taken" }],
        }),
      ),
    ).toEqual(["set 1 · skipped · 20:00 · note: machine taken"]);
  });

  it("keeps a note typed on several lines to one line", () => {
    expect(
      setLines(ex("Remo alto", 1, 1, { sets_: [set(1)], notes_: [{ setNumber: 1, note: "it was\n hard" }] })),
    ).toEqual(["set 1 · 40kg × 10 reps · 20:00 · note: it was hard"]);
  });

  it("carries the notes of an exercise he dropped on its skipped line", () => {
    expect(
      skipLines([
        ex("Dominadas neutras", 3, 0, { notes_: [{ setNumber: 1, note: "bar taken" }] }),
      ]),
    ).toEqual(["skipped exercise: Dominadas neutras (3 sets) · set 1 note: bar taken"]);
  });

  it("shows the notes in the Gym-bro.md block, under the right sets", () => {
    const block = blockFor("2026-11-12", [session({ exercises: [tino()] })]);
    expect(block).toContain("    - set 1 · 40kg × 10 reps · 20:00 · note: incline");
    expect(block).toContain("    - set 2 · 40kg × 10 reps · 20:00\n");
    expect(block).toContain("    - set 3 · 40kg × 8 reps · 20:00 · note: it was hard");
  });

  it("writes nothing extra for a session with no notes at all", () => {
    const plain = ex("Press plano", 1, 1, { sets_: [set(1)] });
    expect(blockFor("2026-11-12", [session({ exercises: [plain] })])).not.toContain("note");
  });
});

describe("muscles", () => {
  it("uses his own divider, not a word of its own", () => {
    expect(muscleFields([ex("Sentadillas libres", 3, 3)])).toEqual(["muscles: Piernas"]);
  });

  it("adds up the exercises under one divider", () => {
    expect(
      muscleFields([
        ex("Vuelos laterales", 4, 4),
        ex("Remo alto", 3, 3),
        ex("Dominadas neutras", 3, 3),
      ]),
    ).toEqual(["muscles: Espalda, Hombros"]);
  });

  it("puts the busiest first", () => {
    expect(
      muscleFields([ex("Vuelos laterales", 3, 3), ex("Sentadillas libres", 9, 9)]),
    ).toEqual(["muscles: Piernas, Hombros"]);
  });

  it("breaks a tie on the order of the workout, so a re-run renders the same", () => {
    expect(muscleFields([ex("Remo alto", 3, 3), ex("Vuelos laterales", 3, 3)])).toEqual([
      "muscles: Espalda, Hombros",
    ]);
    expect(muscleFields([ex("Vuelos laterales", 3, 3), ex("Remo alto", 3, 3)])).toEqual([
      "muscles: Hombros, Espalda",
    ]);
  });

  it("counts only what he logged — a skipped exercise trained nothing", () => {
    expect(muscleFields([ex("Remo alto", 3, 3), ex("Vuelos laterales", 3, 0)])).toEqual([
      "muscles: Espalda",
    ]);
  });

  it("names an exercise sitting under no divider instead of guessing one", () => {
    expect(muscleFields([ex("Remo alto", 3, 3), ex("Cinta de correr", 2, 2)])).toEqual([
      "muscles: Espalda",
      "unmapped: Cinta de correr",
    ]);
  });

  it("treats a blank divider as no divider", () => {
    expect(muscleFields([ex("Remo alto", 3, 3, { section: "   " })])).toEqual([
      "unmapped: Remo alto",
    ]);
  });

  it("names an undivided exercise once, however many times it appears", () => {
    expect(muscleFields([ex("Cinta de correr", 1, 1), ex("Cinta de correr", 1, 1)])).toEqual([
      "unmapped: Cinta de correr",
    ]);
  });

  it("has nothing to say about a session with no logged sets", () => {
    expect(muscleFields([ex("Remo alto", 3, 0)])).toEqual([]);
  });

  it("leaves an undivided exercise he skipped alone — it distorted nothing", () => {
    expect(muscleFields([ex("Remo alto", 3, 3), ex("Cinta de correr", 2, 0)])).toEqual([
      "muscles: Espalda",
    ]);
  });
});

describe("the session's own note", () => {
  it("is a line of its own when he wrote one", () => {
    expect(noteLines(session({ note: "20min cardio, two extra chest" }))).toEqual([
      "note: 20min cardio, two extra chest",
    ]);
  });

  it("is nothing at all when he wrote none", () => {
    expect(noteLines(session({ note: null }))).toEqual([]);
    expect(noteLines(session({ note: "   " }))).toEqual([]);
  });

  it("keeps a note he typed on several lines to one line", () => {
    expect(noteLines(session({ note: "20min cardio\n  two extra chest" }))).toEqual([
      "note: 20min cardio two extra chest",
    ]);
  });

  it("sits above the exercises, because it is about the day", () => {
    const lines = blockFor("2026-11-12", [
      session({ note: "20min cardio", exercises: [ex("Remo alto", 1, 1, { sets_: [set(1)] })] }),
    ]).split("\n");
    expect(lines[1]).toBe("  - note: 20min cardio");
    expect(lines[2].startsWith("  - done: Remo alto")).toBe(true);
  });
});

describe("a day's block", () => {
  it("is one summary line, then what was done, then what was not", () => {
    const block = blockFor("2026-11-12", [
      session({
        exercises: [
          ex("Dominadas neutras", 3, 0),
          ex("Remo alto", 3, 3, {
            reps: 27,
            volume: 1957.5,
            targetWeight: 45,
            sets_: [set(1), set(2, { reps: 9 }), set(3, { reps: 8 })],
          }),
        ],
      }),
    ]);
    expect(block).toBe(
      "2026-11-12 · workout: Pequeño Putarraco · day: Day 2 · at: 20:58 · duration: 57min · done: 88% · sets: 23/26 · reps: 262 · volume: 8,281kg · muscles: Espalda · ended: 21:55\n" +
        "  - done: Remo alto · 3 sets · 27 reps · 1,958kg · target: 3 × 10 reps @ 45kg\n" +
        "    - set 1 · 40kg × 10 reps · 20:00\n" +
        "    - set 2 · 40kg × 9 reps · 20:00\n" +
        "    - set 3 · 40kg × 8 reps · 20:00\n" +
        "  - skipped exercise: Dominadas neutras (3 sets)",
    );
  });

  it("is a bare summary line when there is nothing to detail", () => {
    expect(blockFor("2026-11-12", [session({ logged: 26, exercises: [] })]).split("\n")).toHaveLength(1);
  });

  it("is nothing at all on a day with no sessions", () => {
    expect(blockFor("2026-11-12", [])).toBeNull();
  });

  it("keeps two sessions in one block, totalled, with a line each", () => {
    const morning = session({
      day: "Day 1",
      startedAt: at("2026-11-12T11:00:00Z"), // 08:00
      endedAt: at("2026-11-12T11:30:00Z"),
      logged: 10,
      planned: 10,
      reps: 100,
      volume: 2000,
      exercises: [
        ex("Press plano", 2, 2, { reps: 100, volume: 2000, sets_: [set(1), set(2)] }),
      ],
    });
    const evening = session({
      day: "Day 3",
      startedAt: at("2026-11-12T23:00:00Z"), // 20:00
      endedAt: at("2026-11-12T23:40:00Z"),
      logged: 6,
      planned: 8,
      reps: 60,
      volume: 450,
      exercises: [
        ex("Vuelos laterales", 2, 2, { reps: 60, volume: 450, sets_: [set(1), set(2)] }),
        ex("Face pulls", 2, 0),
      ],
    });
    const lines = blockFor("2026-11-12", [morning, evening]).split("\n");
    expect(lines).toEqual([
      "2026-11-12 · sessions: 2 · workout: Pequeño Putarraco · day: Day 1, Day 3 · at: 08:00 · duration: 70min · done: 89% · sets: 16/18 · reps: 160 · volume: 2,450kg · muscles: Pecho, Hombros",
      "  - session 1 · workout: Pequeño Putarraco · day: Day 1 · at: 08:00 · duration: 30min · done: 100% · sets: 10/10 · reps: 100 · volume: 2,000kg · muscles: Pecho · ended: 08:30",
      "  - done: Press plano · 2 sets · 100 reps · 2,000kg · target: 2 × 10 reps",
      "    - set 1 · 40kg × 10 reps · 20:00",
      "    - set 2 · 40kg × 10 reps · 20:00",
      "  - session 2 · workout: Pequeño Putarraco · day: Day 3 · at: 20:00 · duration: 40min · done: 75% · sets: 6/8 · reps: 60 · volume: 450kg · muscles: Hombros · ended: 20:40",
      "  - done: Vuelos laterales · 2 sets · 60 reps · 450kg · target: 2 × 10 reps",
      "    - set 1 · 40kg × 10 reps · 20:00",
      "    - set 2 · 40kg × 10 reps · 20:00",
      "  - skipped exercise: Face pulls (2 sets)",
    ]);
  });

  it("indents a set under its exercise, two spaces then four", () => {
    const block = blockFor("2026-11-12", [
      session({ exercises: [ex("Remo alto", 1, 1, { sets_: [set(1)] })] }),
    ]);
    const [, exercise, oneSet] = block.split("\n");
    expect(exercise.startsWith("  - ")).toBe(true);
    expect(oneSet.startsWith("    - ")).toBe(true);
  });
});

describe("reading the file back", () => {
  const file =
    "# Gym-bro\n\n" +
    "2026-11-05 · workout: P · day: Day 1 · sets: 27/27\n" +
    "2026-11-12 · workout: P · day: Day 2 · sets: 20/26\n" +
    "  - skipped exercise: Dominadas neutras (3 sets)\n" +
    "2026-11-12 · workout: P · day: Day 2 · sets: 23/26\n";

  it("attaches detail lines to the dated line above them", () => {
    const blocks = parseBlocks(file);
    expect(blocks).toHaveLength(3);
    expect(blocks[1].text.split("\n")).toHaveLength(2);
  });

  it("ignores the heading and the blank lines", () => {
    expect(parseBlocks(file).every((b) => /^\d{4}-\d{2}-\d{2} · /.test(b.text))).toBe(true);
  });

  it("treats the last block for a date as the true one", () => {
    expect(lastBlockFor(file, "2026-11-12")).toBe(
      "2026-11-12 · workout: P · day: Day 2 · sets: 23/26",
    );
  });

  it("has nothing for a date that was never logged", () => {
    expect(lastBlockFor(file, "2026-11-06")).toBeNull();
    expect(lastBlockFor("", "2026-11-06")).toBeNull();
  });

  it("writes nothing when a day is already logged with the same data", () => {
    const same = { date: "2026-11-12", text: "2026-11-12 · workout: P · day: Day 2 · sets: 23/26" };
    expect(blocksToAppend(file, [same])).toEqual([]);
  });

  it("appends a fresh block when a day's data has since changed", () => {
    const later = { date: "2026-11-12", text: "2026-11-12 · workout: P · day: Day 2 · sets: 26/26" };
    expect(blocksToAppend(file, [later])).toEqual([later]);
  });

  it("appends a day that is not in the file yet", () => {
    const fresh = { date: "2026-11-13", text: "2026-11-13 · workout: P · day: Day 3 · sets: 9/25" };
    expect(blocksToAppend(file, [fresh, null])).toEqual([fresh]);
  });
});

describe("appending", () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "lifedata-"));

  it("creates the file with its heading", () => {
    const file = path.join(tmp(), "Gym-bro.md");
    appendBlocks(file, [{ date: "2026-11-12", text: "2026-11-12 · sets: 23/26" }]);
    expect(fs.readFileSync(file, "utf8")).toBe("# Gym-bro\n\n2026-11-12 · sets: 23/26\n");
  });

  it("adds to what is there without touching it", () => {
    const file = path.join(tmp(), "Gym-bro.md");
    fs.writeFileSync(file, "# Gym-bro\n\n2026-11-05 · sets: 27/27\n");
    appendBlocks(file, [
      { date: "2026-11-12", text: "2026-11-12 · sets: 23/26\n  - skipped sets: Remo 1 of 3" },
    ]);
    expect(fs.readFileSync(file, "utf8")).toBe(
      "# Gym-bro\n\n2026-11-05 · sets: 27/27\n2026-11-12 · sets: 23/26\n  - skipped sets: Remo 1 of 3\n",
    );
  });

  it("starts a new line when the file does not end with one", () => {
    const file = path.join(tmp(), "Gym-bro.md");
    fs.writeFileSync(file, "# Gym-bro\n\n2026-11-05 · sets: 27/27");
    appendBlocks(file, [{ date: "2026-11-12", text: "2026-11-12 · sets: 23/26" }]);
    expect(fs.readFileSync(file, "utf8")).toBe(
      "# Gym-bro\n\n2026-11-05 · sets: 27/27\n2026-11-12 · sets: 23/26\n",
    );
  });

  it("does not create a file when there is nothing to say", () => {
    const file = path.join(tmp(), "Gym-bro.md");
    expect(appendBlocks(file, [])).toBe(0);
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe("writing as he finishes (--live)", () => {
  const DATE = "2026-11-12";
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "lifedata-live-"));

  // 08:00–08:30 and 20:00–20:40 in Buenos Aires.
  const morning = session({
    day: "Day 1",
    startedAt: at("2026-11-12T11:00:00Z"),
    endedAt: at("2026-11-12T11:30:00Z"),
    logged: 2,
    planned: 2,
    reps: 20,
    volume: 800,
    exercises: [ex("Press plano", 2, 2, { sets_: [set(1), set(2)] })],
  });
  const evening = session({
    day: "Day 3",
    startedAt: at("2026-11-12T23:00:00Z"),
    endedAt: at("2026-11-12T23:40:00Z"),
    logged: 2,
    planned: 2,
    reps: 20,
    volume: 400,
    exercises: [ex("Vuelos laterales", 2, 2, { sets_: [set(1), set(2)] })],
  });
  const underWay = { ...evening, finished: false, endedAt: at("2026-11-12T23:20:00Z") };

  /** A fake Life data folder, a fake state file, and a database that says what it's told. */
  function harness() {
    const dir = tmp();
    const statePath = path.join(tmp(), "gym-bro", "lifedata.json");
    const file = path.join(dir, "Gym-bro.md");
    const calls = [];
    let answer = { byDate: new Map(), openActivity: null };
    let failure = null;
    const read = async (dates) => {
      calls.push(dates);
      if (failure) throw failure;
      return answer;
    };
    return {
      dir,
      file,
      statePath,
      calls,
      text: () => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null),
      state: () => readState(statePath),
      answer: (byDate, openActivity = null) => {
        answer = { byDate: new Map(Object.entries(byDate)), openActivity };
      },
      fail: (e) => {
        failure = e;
      },
      run: (now, extra = {}) => runLive({ now, dir, statePath, read, ...extra }),
    };
  }

  it("writes the session's block the minute he taps Finish, not the next morning", async () => {
    const h = harness();
    h.answer({ [DATE]: [morning] });
    const appended = await h.run(at("2026-11-12T11:31:00Z")); // 08:31, same day
    expect(appended).toHaveLength(1);
    expect(h.text()).toBe(`# Gym-bro\n\n${blockFor(DATE, [morning])}\n`);
  });

  it("leaves a session he is still doing out of the file", async () => {
    const h = harness();
    h.answer({ [DATE]: [underWay] }, at("2026-11-12T23:20:00Z").getTime());
    expect(await h.run(at("2026-11-12T23:21:00Z"))).toEqual([]);
    expect(h.text()).toBeNull();
  });

  it("adds a second session the same day as a second block, with its own times, and keeps the first", async () => {
    const h = harness();
    h.answer({ [DATE]: [morning] });
    await h.run(at("2026-11-12T11:31:00Z"));
    const first = blockFor(DATE, [morning]);

    // The evening session is under way: nothing changes in the file.
    h.answer({ [DATE]: [morning, underWay] }, at("2026-11-12T23:20:00Z").getTime());
    expect(await h.run(at("2026-11-12T23:21:00Z"))).toEqual([]);

    // He taps Finish.
    h.answer({ [DATE]: [morning, evening] });
    expect(await h.run(at("2026-11-12T23:41:00Z"))).toHaveLength(1);

    const text = h.text();
    expect(text.startsWith(`# Gym-bro\n\n${first}\n`)).toBe(true); // never overwritten
    const blocks = parseBlocks(text);
    expect(blocks.map((b) => b.date)).toEqual([DATE, DATE]);
    expect(blocks[0].text).toBe(first);

    // The day's summary line now totals both; each session keeps its own times.
    const last = lastBlockFor(text, DATE).split("\n");
    expect(last[0]).toMatch(/^2026-11-12 · sessions: 2 · .* · at: 08:00 · duration: 70min · .* · sets: 4\/4 /);
    expect(last.filter((l) => l.startsWith("  - session "))).toEqual([
      expect.stringMatching(/^  - session 1 · .* · at: 08:00 · .* · ended: 08:30$/),
      expect.stringMatching(/^  - session 2 · .* · at: 20:00 · .* · ended: 20:40$/),
    ]);
    expect(lastBlockFor(text, DATE)).toBe(blockFor(DATE, [morning, evening]));
  });

  it("writes nothing twice", async () => {
    const h = harness();
    h.answer({ [DATE]: [morning] });
    await h.run(at("2026-11-12T11:31:00Z"));
    const before = h.text();
    const later = new Date(at("2026-11-12T11:31:00Z").getTime() + IDLE_EVERY_MS);
    expect(await h.run(later)).toEqual([]);
    expect(h.text()).toBe(before);
  });

  it("puts a workout that ends after midnight on the day it started", async () => {
    const h = harness();
    const late = session({
      startedAt: at("2026-11-13T02:30:00Z"), // 23:30 on the 12th
      endedAt: at("2026-11-13T04:10:00Z"), // 01:10 on the 13th
    });
    h.answer({ [DATE]: [late] });
    const [block] = await h.run(at("2026-11-13T04:11:00Z"));
    expect(block.date).toBe(DATE);
    expect(h.calls[0]).toContain(DATE); // 01:11 is still the 12th's day
  });

  it("asks every minute while he trains and every half hour otherwise", () => {
    const now = at("2026-11-12T23:21:00Z");
    const t = now.getTime();
    expect(planNext(now, null)).toBe(t + IDLE_EVERY_MS);
    expect(planNext(now, t - 10 * 60_000)).toBe(t + WATCH_EVERY_MS);
    // Nothing logged for four hours: an abandoned session, not a workout.
    expect(planNext(now, t - 4 * 3600_000)).toBe(t + IDLE_EVERY_MS);
    expect(WATCH_EVERY_MS).toBeLessThan(60_000); // so the next one-minute tick looks
  });

  it("keeps looking every minute until the session is finished", async () => {
    const h = harness();
    const t0 = at("2026-11-12T23:21:00Z").getTime();
    h.answer({ [DATE]: [underWay] }, t0 - 60_000);
    await h.run(new Date(t0));
    await h.run(new Date(t0 + 60_000));
    expect(h.calls).toHaveLength(2);
  });

  it("does not touch the database between checks when nothing is going on", async () => {
    const h = harness();
    h.answer({ [DATE]: [morning] });
    const t0 = at("2026-11-12T15:00:00Z").getTime();
    await h.run(new Date(t0));
    // The Mac awake: launchd ticks every minute, and none of them asks.
    for (let t = t0 + 60_000; t < t0 + IDLE_EVERY_MS; t += 60_000) {
      expect(await h.run(new Date(t))).toBeNull();
    }
    expect(h.calls).toHaveLength(1);
    await h.run(new Date(t0 + IDLE_EVERY_MS));
    expect(h.calls).toHaveLength(2);
  });

  it("writes nothing and tries again in a few minutes when the database can't be reached", async () => {
    const h = harness();
    h.fail(new Error("getaddrinfo ENOTFOUND"));
    const t0 = at("2026-11-12T23:41:00Z").getTime();
    await expect(h.run(new Date(t0))).rejects.toThrow("ENOTFOUND");
    expect(h.text()).toBeNull();
    expect(h.state().retryAt).toBe(t0 + RETRY_EVERY_MS);

    expect(await h.run(new Date(t0 + 60_000))).toBeNull(); // not hammering it
    expect(h.calls).toHaveLength(1);

    // Back online: the finish that waited is written.
    h.fail(null);
    h.answer({ [DATE]: [evening] });
    expect(await h.run(new Date(t0 + RETRY_EVERY_MS))).toHaveLength(1);
    expect(h.state().retryAt).toBeUndefined();
  });

  it("writes nothing and tries again when the Life data folder isn't there", async () => {
    const h = harness();
    const t0 = at("2026-11-12T23:41:00Z").getTime();
    await expect(
      runLive({ now: new Date(t0), dir: null, why: "no Drive", statePath: h.statePath, read: async () => ({}) }),
    ).rejects.toThrow("no Drive");
    expect(h.state().retryAt).toBe(t0 + RETRY_EVERY_MS);
  });

  it("still re-checks the closed week once a day, after 04:05", async () => {
    // 04:03 on the 13th: the 12th has closed, but the nightly check waits.
    expect(due({}, at("2026-11-13T07:03:00Z"))).toMatchObject({ nightly: false, closed: DATE });
    expect(due({}, at("2026-11-13T07:06:00Z"))).toMatchObject({ nightly: true, closed: DATE });
    expect(due({ nightlyFor: DATE }, at("2026-11-13T07:06:00Z")).nightly).toBe(false);

    const h = harness();
    await h.run(at("2026-11-13T07:06:00Z"));
    expect(h.calls[0]).toHaveLength(NIGHTLY_DAYS + 1); // 8 closed days, and today
    expect(h.calls[0].slice(-2)).toEqual([DATE, "2026-11-13"]);
    expect(h.state().nightlyFor).toBe(DATE);

    await h.run(at("2026-11-13T07:40:00Z"));
    expect(h.calls[1]).toEqual([DATE, "2026-11-13"]); // just yesterday and today
  });

  it("keeps an unfinished session on a closed day, so day and night checks agree", async () => {
    const abandoned = { ...underWay, startedAt: at("2026-11-11T23:00:00Z"), endedAt: at("2026-11-11T23:20:00Z") };
    const byDate = new Map([["2026-11-11", [abandoned]], [DATE, [underWay]]]);
    const blocks = candidatesFor(["2026-11-11", DATE], byDate, DATE);
    expect(blocks.map((b) => b.date)).toEqual(["2026-11-11"]);
    expect(blocks[0].text).toContain("status: unfinished");

    // Written by the nightly check; the next check during the day adds nothing.
    const h = harness();
    h.answer({ "2026-11-11": [abandoned] });
    await h.run(at("2026-11-12T07:06:00Z"));
    expect(h.text()).toContain("status: unfinished");
    expect(await h.run(at("2026-11-12T08:00:00Z"))).toEqual([]);
  });

  it("looks on a dry run even when it is not time, and changes nothing", async () => {
    const h = harness();
    h.answer({ [DATE]: [morning] });
    const t0 = at("2026-11-12T11:31:00Z");
    expect(await h.run(t0, { dryRun: true })).toHaveLength(1);
    expect(await h.run(t0, { dryRun: true })).toHaveLength(1);
    expect(h.text()).toBeNull();
    expect(fs.existsSync(h.statePath)).toBe(false);
  });
});

describe("a session left open for days (12/12, finished 14/12)", () => {
  // Started 12/12 17:14, sets until 17:51, paused 84 minutes somewhere, then
  // left open. On 14/12 at 12:32 the last 9 sets were typed in within seconds
  // and Finish was tapped — the real shape of the session the card is about.
  const startedAt = at("2026-12-12T20:14:07Z"); // 17:14
  const onTheDay = [at("2026-12-12T20:17:18Z"), at("2026-12-12T20:40:00Z"), at("2026-12-12T20:51:24Z")];
  const typedInLater = [at("2026-12-14T15:32:37Z"), at("2026-12-14T15:32:45Z")];
  const finishedAt = at("2026-12-14T15:32:48Z"); // 14/12 12:32
  const pausedMs = 84 * 60_000;

  it("ends at the last set before the gap, not at the Finish two days later", () => {
    const end = activeEnd({ startedAt, times: [...onTheDay, ...typedInLater], finishedAt, pausedMs });
    expect(end.leftOpen).toBe(true);
    expect(end.endedAt).toEqual(at("2026-12-12T20:51:24Z")); // 17:51
  });

  it("keeps an ordinary finish exactly as it was", () => {
    const fin = at("2026-12-12T20:55:00Z");
    expect(activeEnd({ startedAt, times: onTheDay, finishedAt: fin, pausedMs: 0 })).toEqual({
      endedAt: fin,
      leftOpen: false,
    });
    // A long pause in the middle is a pause, not a session left open.
    const afterPause = at("2026-12-13T00:30:00Z"); // 4h10 after the last set
    const resumed = activeEnd({
      startedAt,
      times: [...onTheDay, afterPause],
      finishedAt: at("2026-12-13T00:35:00Z"),
      pausedMs: 4 * 3600_000,
    });
    expect(resumed.leftOpen).toBe(false);
    // An unfinished session ends at its last set before the trail went cold.
    expect(activeEnd({ startedAt, times: [...onTheDay, ...typedInLater], pausedMs }).endedAt).toEqual(
      at("2026-12-12T20:51:24Z"),
    );
    expect(activeEnd({ startedAt, times: [] }).endedAt).toBeNull();
    expect(LEFT_OPEN_AFTER_MS).toBe(3 * 3600_000);
  });

  it("writes a duration in minutes, not 2514, on its own day, and says when it was finished", () => {
    const { endedAt, leftOpen } = activeEnd({
      startedAt,
      times: [...onTheDay, ...typedInLater],
      finishedAt,
      pausedMs,
    });
    const s = session({ day: "Day 1", startedAt, endedAt, finishedAt, leftOpen, pausedMs, logged: 27, planned: 27 });
    expect(activeMinutes(s)).toBe(37);
    const block = blockFor(lifeDate(startedAt), [s]);
    const summary = block.split("\n")[0];
    expect(summary.startsWith("2026-12-12 · ")).toBe(true);
    expect(summary).toContain("at: 17:14 · duration: 37min");
    expect(summary).toContain("ended: 17:51 · left open: finished 2026-12-14 12:32");
    expect(summary).not.toMatch(/duration: \d{4,}min/);
  });

  it("counts an ordinary session the same as always, pause taken off", () => {
    const s = session({ pausedMs: 10 * 60_000 }); // 20:58–21:55
    expect(activeMinutes(s)).toBe(47);
    expect(sessionFields(s)).not.toContainEqual(expect.stringMatching(/^left open/));
  });
});

describe("telling the app, and the log (--live)", () => {
  const DATE = "2026-11-12";
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "lifedata-status-"));
  const first = session({
    id: "11111111-1111-4111-8111-111111111111",
    day: "Day 1",
    startedAt: at("2026-11-12T11:00:00Z"), // 08:00
    endedAt: at("2026-11-12T11:30:00Z"),
    logged: 2,
    planned: 2,
    exercises: [
      ex("Press plano", 2, 2, {
        sets_: [set(1), set(2)],
        notes_: [{ setNumber: 2, note: "incline, flat bench taken" }],
      }),
    ],
  });
  const second = session({
    id: "22222222-2222-4222-8222-222222222222",
    day: "Day 3",
    startedAt: at("2026-11-12T23:00:00Z"), // 20:00
    endedAt: at("2026-11-12T23:40:00Z"),
    logged: 2,
    planned: 2,
    exercises: [ex("Vuelos laterales", 2, 2, { sets_: [set(1), set(2)] })],
  });

  function harness() {
    const dir = tmp();
    const statePath = path.join(tmp(), "lifedata.json");
    let answer = { byDate: new Map(), openActivity: null, user: { email: "martin@example.test" } };
    let failure = null;
    return {
      dir,
      statePath,
      text: () => fs.readFileSync(path.join(dir, "Gym-bro.md"), "utf8"),
      state: () => readState(statePath),
      answer: (byDate) => {
        answer = { ...answer, byDate: new Map(Object.entries(byDate)) };
      },
      fail: (e) => {
        failure = e;
      },
      check: (now, extra = {}) =>
        liveCheck({
          now,
          dir,
          statePath,
          read: async () => {
            if (failure) throw failure;
            return answer;
          },
          ...extra,
        }),
    };
  }

  it("says which finished sessions are now in the file, and when they were appended", async () => {
    const h = harness();
    h.answer({ [DATE]: [first] });
    const now = at("2026-11-12T11:31:00Z");
    const r = await h.check(now);
    expect(r).toMatchObject({ checked: true, ok: true, recovered: null, userEmail: "martin@example.test" });
    expect(r.written).toEqual([{ sessionId: first.id, appendedAt: now.toISOString() }]);
    // The per-set notes that came in today ride on their set's line.
    expect(h.text()).toContain("set 2 · 40kg × 10 reps · 20:00 · note: incline, flat bench taken");

    // Next check, nothing new: still written, but not appended again.
    const later = await h.check(at("2026-11-12T12:05:00Z"));
    expect(later.appended).toEqual([]);
    expect(later.written).toEqual([{ sessionId: first.id, appendedAt: null }]);

    expect(statusPayload(r, now)).toEqual({
      at: now.toISOString(),
      ok: true,
      error: null,
      userEmail: "martin@example.test",
      written: r.written,
    });
  });

  it("writes two sessions the same day as one block with sessions: 2, both written", async () => {
    const h = harness();
    h.answer({ [DATE]: [first] });
    await h.check(at("2026-11-12T11:31:00Z"));
    h.answer({ [DATE]: [first, second] });
    const now = at("2026-11-12T23:41:00Z");
    const r = await h.check(now);
    expect(r.appended).toHaveLength(1);
    const last = lastBlockFor(h.text(), DATE);
    expect(last.split("\n")[0]).toMatch(/^2026-11-12 · sessions: 2 · /);
    expect(parseBlocks(h.text())).toHaveLength(2); // the first block is still there
    expect(r.written).toEqual([
      { sessionId: first.id, appendedAt: now.toISOString() },
      { sessionId: second.id, appendedAt: now.toISOString() },
    ]);
  });

  it("counts failed attempts with their reason, and marks the first check that works again", async () => {
    const h = harness();
    const t0 = at("2026-11-12T23:41:00Z").getTime();
    h.fail(new Error("connect ECONNREFUSED 127.0.0.1:5999"));
    const r1 = await h.check(new Date(t0));
    expect(r1).toMatchObject({ checked: true, ok: false, reason: "connect ECONNREFUSED 127.0.0.1:5999" });
    expect(r1.failing).toEqual({ since: t0, count: 1, reason: "connect ECONNREFUSED 127.0.0.1:5999" });
    expect(statusPayload(r1, new Date(t0))).toMatchObject({
      ok: false,
      error: "connect ECONNREFUSED 127.0.0.1:5999",
      written: [],
    });

    expect((await h.check(new Date(t0 + 60_000))).checked).toBe(false); // waits for the retry
    const r2 = await h.check(new Date(t0 + RETRY_EVERY_MS));
    expect(r2.failing).toMatchObject({ since: t0, count: 2 });
    expect(h.state().failing.count).toBe(2);

    h.fail(null);
    h.answer({ [DATE]: [second] });
    const r3 = await h.check(new Date(t0 + 2 * RETRY_EVERY_MS));
    expect(r3.ok).toBe(true);
    expect(r3.recovered).toMatchObject({ since: t0, count: 2 });
    expect(r3.appended).toHaveLength(1);
    expect(h.state().failing).toBeUndefined();
    expect(h.state().userEmail).toBe("martin@example.test");

    // The next one is an ordinary check again.
    expect((await h.check(new Date(t0 + 2 * RETRY_EVERY_MS + IDLE_EVERY_MS))).recovered).toBeNull();
  });

  it("treats a folder that isn't there as a failure like any other", async () => {
    const h = harness();
    const r = await liveCheck({
      now: at("2026-11-12T23:41:00Z"),
      dir: null,
      why: 'no "Life data" folder found — set LIFE_DATA_DIR',
      statePath: h.statePath,
      read: async () => ({ byDate: new Map() }),
    });
    expect(r).toMatchObject({ ok: false, reason: 'no "Life data" folder found — set LIFE_DATA_DIR' });
  });

  it("re-checks the day of a session finished days after it started", async () => {
    // The live check asks for yesterday and today; the database answers with
    // the 12th as well, because a session started then was finished today.
    const h = harness();
    const startedAt = at("2026-11-12T20:14:00Z");
    const left = session({
      id: "33333333-3333-4333-8333-333333333333",
      startedAt,
      endedAt: at("2026-11-12T20:51:00Z"),
      finishedAt: at("2026-11-14T15:32:00Z"),
      leftOpen: true,
    });
    const r = await liveCheck({
      now: at("2026-11-14T15:33:00Z"),
      dir: h.dir,
      statePath: h.statePath,
      read: async (dates) => ({
        byDate: new Map([[DATE, [left]]]),
        openActivity: null,
        dates: [DATE, ...dates],
        user: { email: "martin@example.test" },
      }),
    });
    expect(r.appended.map((b) => b.date)).toEqual([DATE]);
    expect(r.written).toEqual([{ sessionId: left.id, appendedAt: "2026-11-14T15:33:00.000Z" }]);
    expect(h.text()).toContain("duration: 37min");
  });

  it("looks straight away when the Mac wakes up, instead of waiting out the half hour", async () => {
    // The Mac checked at 19:55 with nothing under way, so the next check is
    // planned for 20:25. It sleeps through his session; on waking it looks at
    // once rather than at the planned time.
    const h = harness();
    const t0 = at("2026-11-12T22:55:00Z").getTime(); // 19:55, idle check
    await h.check(new Date(t0));
    expect(h.state().nextCheckAt).toBe(t0 + IDLE_EVERY_MS);
    expect((await h.check(new Date(t0 + 60_000))).checked).toBe(false); // awake, idle: waits
    expect(h.state().tickAt).toBe(t0 + 60_000);

    // Asleep from 19:56 for 6 minutes — longer than SLEPT_AFTER_MS without a
    // tick — and still well before the planned check.
    h.answer({ [DATE]: [second] });
    const woke = t0 + 60_000 + SLEPT_AFTER_MS + 60_000;
    expect(woke).toBeLessThan(t0 + IDLE_EVERY_MS);
    const r = await h.check(new Date(woke));
    expect(r).toMatchObject({ checked: true, ok: true });
    expect(r.appended).toHaveLength(1);
  });

  it("retries 5 minutes after a failed check made on waking, not at the half-hour plan", async () => {
    const h = harness();
    const t0 = at("2026-11-12T22:55:00Z").getTime();
    await h.check(new Date(t0)); // idle: next check planned for t0 + 30 min
    await h.check(new Date(t0 + 60_000)); // a tick, awake
    const woke = t0 + 60_000 + SLEPT_AFTER_MS + 60_000;
    h.fail(new Error("write CONNECT_TIMEOUT"));
    expect(await h.check(new Date(woke))).toMatchObject({ ok: false });
    // Awake again, ticking every minute: the next attempt is at the retry.
    for (let t = woke + 60_000; t < woke + RETRY_EVERY_MS; t += 60_000) {
      expect((await h.check(new Date(t))).checked).toBe(false);
    }
    const again = await h.check(new Date(woke + RETRY_EVERY_MS));
    expect(again).toMatchObject({ checked: true, ok: false, failing: { count: 2 } });
    expect(woke + RETRY_EVERY_MS).toBeLessThan(t0 + IDLE_EVERY_MS);
  });

  it("logs one dated line per failed attempt and one on recovery", () => {
    const now = at("2026-12-14T18:07:00Z"); // 15:07
    const f1 = { since: now.getTime(), count: 1, reason: "connect ECONNREFUSED 127.0.0.1:5999" };
    expect(failureLine(f1, now, now.getTime() + RETRY_EVERY_MS)).toBe(
      "[lifedata] 2026-12-14 15:07 live: FAILED (attempt failed): connect ECONNREFUSED 127.0.0.1:5999 — nothing written, next try 15:12",
    );
    const f3 = { ...f1, count: 3, since: now.getTime() - 10 * 60_000 };
    expect(failureLine(f3, now, now.getTime() + RETRY_EVERY_MS)).toContain(
      "FAILED (attempt 3 failing since 14:57)",
    );
    expect(recoveryLine(f3, at("2026-12-14T18:12:00Z"))).toBe(
      "[lifedata] 2026-12-14 15:12 live: recovered after 3 failed attempts since 14:57 (last: connect ECONNREFUSED 127.0.0.1:5999)",
    );
  });

  it("posts the report with the token, and says what the app answered when it says no", async () => {
    const calls = [];
    const ok = async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };
    await reportStatus({ url: "http://app.test/api/lifedata/status", token: "s3cret", payload: { ok: true }, fetchImpl: ok });
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.headers.authorization).toBe("Bearer s3cret");
    expect(JSON.parse(calls[0].init.body)).toEqual({ ok: true });

    const missing = async () =>
      new Response(JSON.stringify({ error: "the lifedata tables are missing" }), { status: 503 });
    await expect(
      reportStatus({ url: "http://app.test", token: "s3cret", payload: {}, fetchImpl: missing }),
    ).rejects.toThrow(/the app answered 503 .*tables are missing/);
  });
});
