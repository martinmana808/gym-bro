import { describe, expect, it } from "vitest";
import { cleanSetNote, SET_NOTE_MAX, setNoteKey, setNotesMap, withSetNote } from "./setNotes";

const EX = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("per-set notes", () => {
  it("keeps Tino's three sets apart: a note on 1, none on 2, a note on 3", () => {
    let notes = setNotesMap([]);
    notes = withSetNote(notes, EX, 1, "incline");
    notes = withSetNote(notes, EX, 3, "it was hard");
    expect(notes.get(setNoteKey(EX, 1))).toBe("incline");
    expect(notes.has(setNoteKey(EX, 2))).toBe(false);
    expect(notes.get(setNoteKey(EX, 3))).toBe("it was hard");
  });

  it("is optional: a blank note is no note, and clears one that was there", () => {
    expect(cleanSetNote("")).toBe("");
    expect(cleanSetNote("   \n ")).toBe("");
    const notes = withSetNote(new Map([[setNoteKey(EX, 1), "incline"]]), EX, 1, "  ");
    expect(notes.size).toBe(0);
    expect(withSetNote(new Map(), EX, 2, "").size).toBe(0);
  });

  it("never mutates the map it was given", () => {
    const before = new Map([[setNoteKey(EX, 1), "incline"]]);
    withSetNote(before, EX, 1, "");
    expect(before.get(setNoteKey(EX, 1))).toBe("incline");
  });

  it("is one trimmed line, capped", () => {
    expect(cleanSetNote("  it was\n  hard ")).toBe("it was hard");
    expect(cleanSetNote("a\r\nb")).toBe("a b");
    expect(cleanSetNote("x".repeat(SET_NOTE_MAX + 50))).toHaveLength(SET_NOTE_MAX);
  });

  it("drops blank rows when building the map", () => {
    const m = setNotesMap([
      { exerciseId: EX, setNumber: 1, note: "incline" },
      { exerciseId: EX, setNumber: 2, note: " " },
    ]);
    expect([...m.keys()]).toEqual([setNoteKey(EX, 1)]);
  });
});
