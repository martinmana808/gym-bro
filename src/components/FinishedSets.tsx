"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { logSet, saveSetNote } from "@/app/actions";
import { NumberSelect } from "@/components/NumberSelect";
import { SetGrid } from "@/components/SetGrid";
import { NoteIcon } from "@/components/SetNoteField";
import {
  cleanSetNote,
  SET_NOTE_MAX,
  setNotesMap,
  withSetNote,
  type SetNoteEntry,
} from "@/lib/setNotes";
import {
  blockLabel,
  formatLoggedSet,
  type RunnerBlock,
  type RunnerExercise,
  type SetEntry,
} from "@/lib/workout";

const cellKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`;

export function FinishedSets({
  sessionId,
  blocks,
  initialEntries,
  initialNotes,
}: {
  sessionId: string;
  blocks: RunnerBlock[];
  initialEntries: SetEntry[];
  initialNotes: SetNoteEntry[];
}) {
  const router = useRouter();
  const [entries, setEntries] = useState<Map<string, SetEntry>>(
    () => new Map(initialEntries.map((e) => [cellKey(e.exerciseId, e.setNumber), e])),
  );
  // exerciseId#setNumber → note
  const [notes, setNotes] = useState(() => setNotesMap(initialNotes));
  const [editing, setEditing] = useState<{ exercise: RunnerExercise; setNumber: number } | null>(
    null,
  );
  const [editMode, setEditMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const exercises = blocks.flatMap((b) => b.exercises);

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-[0.15em] text-ink/60">Sets</h2>
        <button
          onClick={() => setEditMode((v) => !v)}
          className="text-sm text-ink/60 transition hover:text-ink"
        >
          {editMode ? "Done editing" : "Edit sets"}
        </button>
      </div>

      {editMode ? (
        <SetGrid
          blocks={blocks}
          entries={[...entries.values()]}
          noteKeys={notes}
          onCellTap={(exerciseId, setNumber) => {
            const exercise = exercises.find((e) => e.id === exerciseId);
            if (exercise) setEditing({ exercise, setNumber });
          }}
        />
      ) : (
        <>
          {/* One card per block, so a superset reads as a superset here too
              rather than as a run of unrelated exercises. */}
          {blocks.map((block) => {
            const rows = block.exercises
              .map((e) => ({
                exercise: e,
                sets: [...entries.values()]
                  .filter((l) => l.exerciseId === e.id)
                  .sort((a, b) => a.setNumber - b.setNumber),
                notes: [...notes]
                  .filter(([key]) => key.startsWith(`${e.id}#`))
                  .map(([key, note]) => ({ setNumber: Number(key.split("#")[1]), note }))
                  .sort((a, b) => a.setNumber - b.setNumber),
              }))
              .filter((r) => r.sets.length || r.notes.length);
            if (!rows.length) return null;
            const grouped = block.exercises.length > 1;
            return (
              <div
                key={block.id}
                className="well px-4 py-3"
              >
                {grouped && (
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink/60">
                    {blockLabel(block.exercises.length)}
                  </p>
                )}
                <div className="flex flex-col gap-1.5">
                  {rows.map((r) => (
                    <div key={r.exercise.id}>
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-medium">{r.exercise.name}</span>
                        <span className="whitespace-nowrap text-sm metric text-ink">
                          {r.sets.map((l, i) => (
                            <span key={l.setNumber}>
                              {i > 0 && " · "}
                              {formatLoggedSet(l, r.exercise.weightUnit)}
                              {notes.has(cellKey(r.exercise.id, l.setNumber)) && (
                                <NoteIcon className="ml-0.5 align-super !h-2 !w-2" />
                              )}
                            </span>
                          ))}
                        </span>
                      </div>
                      {r.notes.map((n) => (
                        <p
                          key={n.setNumber}
                          className="mt-0.5 flex items-baseline gap-1.5 text-sm text-ink/60"
                        >
                          <NoteIcon className="self-center" />
                          <span className="metric">Set {n.setNumber}</span>
                          <span className="min-w-0 break-words text-ink">{n.note}</span>
                        </p>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {entries.size === 0 && <p className="text-sm text-ink/60">No sets were logged.</p>}
        </>
      )}

      {error && <p className="text-sm text-alert">{error}</p>}

      {editing && (
        <SetEditor
          key={cellKey(editing.exercise.id, editing.setNumber)}
          exercise={editing.exercise}
          setNumber={editing.setNumber}
          entry={entries.get(cellKey(editing.exercise.id, editing.setNumber)) ?? null}
          note={notes.get(cellKey(editing.exercise.id, editing.setNumber)) ?? ""}
          onClose={() => setEditing(null)}
          onSave={async (entry, note) => {
            setError(null);
            try {
              await logSet({ sessionId, ...entry });
              setEntries((m) => new Map(m).set(cellKey(entry.exerciseId, entry.setNumber), entry));
              const key = cellKey(entry.exerciseId, entry.setNumber);
              if (cleanSetNote(note) !== (notes.get(key) ?? "")) {
                await saveSetNote({
                  sessionId,
                  exerciseId: entry.exerciseId,
                  setNumber: entry.setNumber,
                  note,
                });
                setNotes((m) => withSetNote(m, entry.exerciseId, entry.setNumber, note));
              }
              setEditing(null);
              router.refresh();
            } catch {
              setError("Could not save the set — try again.");
            }
          }}
        />
      )}
    </section>
  );
}

function SetEditor({
  exercise,
  setNumber,
  entry,
  note: initialNote,
  onClose,
  onSave,
}: {
  exercise: RunnerExercise;
  setNumber: number;
  entry: SetEntry | null;
  note: string;
  onClose: () => void;
  onSave: (entry: SetEntry, note: string) => void;
}) {
  const [note, setNote] = useState(initialNote);
  const isTime = exercise.measurement === "time";
  const [weight, setWeight] = useState(`${entry?.weight ?? ""}`);
  const [reps, setReps] = useState(`${entry?.reps ?? ""}`);
  const [seconds, setSeconds] = useState(`${entry?.timeSeconds ?? ""}`);
  const unit = exercise.weightUnit;

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-ink/60" onClick={onClose}>
      <div
        className="mx-auto w-full max-w-md rounded-t-3xl border-t border-ink/12 bg-canvas p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="section-label">
          Set {setNumber}
        </p>
        <h3 className="mt-1 text-xl font-extrabold tracking-[-0.03em]">{exercise.name}</h3>
        <div className="mt-4 flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-ink/60">
              {unit === "bricks" ? "Weight (bricks)" : "Weight (kg)"}
            </span>
            <NumberSelect
              value={weight}
              onChange={setWeight}
              min={unit === "bricks" ? 1 : 0}
              max={unit === "bricks" ? 25 : 300}
              step={unit === "bricks" ? 1 : 2.5}
              blank
            />
          </label>
          {isTime ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-ink/60">Seconds</span>
              <NumberSelect value={seconds} onChange={setSeconds} min={5} max={300} step={5} />
            </label>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-ink/60">Reps</span>
              <NumberSelect value={reps} onChange={setReps} min={0} max={60} step={1} />
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-sm text-ink/60">Note (optional)</span>
            <input
              className="field w-full px-3.5 py-2.5 text-sm"
              value={note}
              maxLength={SET_NOTE_MAX}
              placeholder="e.g. incline, it was hard"
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        </div>
        <button
          onClick={() =>
            onSave({
              exerciseId: exercise.id,
              setNumber,
              weight: weight === "" ? null : Number(weight),
              reps: isTime || reps === "" ? null : Number(reps),
              timeSeconds: isTime && seconds !== "" ? Number(seconds) : null,
              // Keep "OK" across an unrelated edit (e.g. fixing the weight), but drop it
              // if the user deliberately typed a different rep count.
              hitTarget: !!entry?.hitTarget && reps !== "" && Number(reps) === entry.reps,
            }, note)
          }
          className="btn btn-primary mt-4 w-full py-3.5"
        >
          Save set
        </button>
      </div>
    </div>
  );
}
