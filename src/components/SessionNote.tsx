"use client";

import { useState, useTransition } from "react";
import { saveSessionNote } from "@/app/actions";

/**
 * The note about the whole session, on the finished summary: what the sets and
 * kilos can't say — "20min cardio", "two extra chest exercises", "shoulder
 * felt off".
 *
 * It is written on the finish screen; this is where it is read afterwards and
 * changed if he wants. Saving is optimistic because there is nothing to lose:
 * the text stays on screen, and a failure says so rather than reverting what
 * he typed.
 */
export function SessionNote({ sessionId, initial }: { sessionId: string; initial: string }) {
  const [note, setNote] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, startSaving] = useTransition();

  const save = (value: string) => {
    setNote(value);
    setEditing(false);
    setFailed(false);
    startSaving(async () => {
      try {
        await saveSessionNote(sessionId, value);
      } catch {
        setFailed(true);
      }
    });
  };

  if (editing) {
    return (
      <Editor initial={note} onSave={save} onCancel={() => setEditing(false)} />
    );
  }

  return (
    <div className="card p-4">
      <p className="section-label !text-ink/60">Note</p>
      {note ? (
        <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{note}</p>
      ) : (
        <p className="mt-2 text-sm text-ink/60">Nothing noted for this session.</p>
      )}
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="text-sm text-ink/60 underline decoration-dotted underline-offset-2 transition hover:text-ink"
        >
          {note ? "Edit" : "Add a note"}
        </button>
        {saving && <span className="text-xs text-ink/60">Saving…</span>}
        {failed && <span className="text-xs text-alert">Not saved — try again.</span>}
      </div>
    </div>
  );
}

function Editor({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <div className="card p-4">
      <label className="flex flex-col gap-2">
        <span className="section-label !text-ink/60">Note</span>
        <textarea
          autoFocus
          rows={3}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="20min cardio, two extra chest exercises…"
          className="field w-full resize-none px-3.5 py-2.5 text-sm"
        />
      </label>
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => onSave(value)}
          className="btn btn-primary px-5 py-2 text-xs uppercase tracking-wider"
        >
          Save
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm text-ink/60 transition hover:text-ink"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
