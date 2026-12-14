/**
 * Per-set notes: one optional line on one set of one session — "incline" when
 * the flat bench was taken, "it was hard" on the last one. Pure helpers shared
 * by the runner, History and the server write, so all three agree on what a
 * note is.
 */

/** Longest note kept. A note is a word or two, not a diary entry. */
export const SET_NOTE_MAX = 200;

export const setNoteKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`;

/**
 * What actually gets stored: one line, trimmed, capped. Blank means "no note",
 * and is how a note is cleared — so a note is always optional.
 */
export const cleanSetNote = (raw: string) =>
  raw.replace(/\s*[\r\n]+\s*/g, " ").trim().slice(0, SET_NOTE_MAX);

export type SetNoteEntry = { exerciseId: string; setNumber: number; note: string };

/** exerciseId#setNumber → note, for the notes that say something. */
export const setNotesMap = (notes: readonly SetNoteEntry[]) =>
  new Map(
    notes
      .filter((n) => cleanSetNote(n.note) !== "")
      .map((n) => [setNoteKey(n.exerciseId, n.setNumber), n.note] as const),
  );

/** Set a note in a map without mutating it; blank removes the entry. */
export function withSetNote(
  notes: ReadonlyMap<string, string>,
  exerciseId: string,
  setNumber: number,
  raw: string,
): Map<string, string> {
  const next = new Map(notes);
  const key = setNoteKey(exerciseId, setNumber);
  const note = cleanSetNote(raw);
  if (note) next.set(key, note);
  else next.delete(key);
  return next;
}
