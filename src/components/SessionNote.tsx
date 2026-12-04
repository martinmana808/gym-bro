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
      <p className="section-label !text-zinc-500">Note</p>
      {note ? (
        <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-200">{note}</p>
      ) : (
        <p className="mt-2 text-sm text-zinc-500">Nothing noted for this session.</p>
      )}
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="text-sm text-zinc-400 underline decoration-dotted underline-offset-2 transition hover:text-zinc-200"
        >
          {note ? "Edit" : "Add a note"}
        </button>
        {saving && <span className="text-xs text-zinc-600">Saving…</span>}
        {failed && <span className="text-xs text-red-400">Not saved — try again.</span>}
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
        <span className="section-label !text-zinc-500">Note</span>
        <textarea
          autoFocus
          rows={3}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="20min cardio, two extra chest exercises…"
          className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-800 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-lime-400 focus:outline-none"
        />
      </label>
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={() => onSave(value)}
          className="rounded-full bg-lime-400 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-950 transition hover:bg-lime-300"
        >
          Save
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="text-sm text-zinc-500 transition hover:text-zinc-300"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
