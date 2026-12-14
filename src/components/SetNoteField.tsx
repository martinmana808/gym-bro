"use client";

import { useRef, useState } from "react";
import { SET_NOTE_MAX } from "@/lib/setNotes";

/** The small mark a set with a note carries, wherever sets are drawn. */
export function NoteIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden
      className={`inline-block shrink-0 ${className}`}
    >
      <path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v6.6a1.5 1.5 0 0 1-.44 1.06l-2.9 2.9A1.5 1.5 0 0 1 9.6 14.5H3.5A1.5 1.5 0 0 1 2 13V3.5Zm2 2.25c0 .41.34.75.75.75h6.5a.75.75 0 0 0 0-1.5h-6.5a.75.75 0 0 0-.75.75Zm0 3c0 .41.34.75.75.75h4.5a.75.75 0 0 0 0-1.5h-4.5a.75.75 0 0 0-.75.75Z" />
    </svg>
  );
}

/**
 * One optional line on one set. Closed it is a single tap target — "+ Note"
 * when empty, the note itself when there is one — and the tap opens a focused
 * input, so writing "incline" is tap, type, done. Blur or Enter saves; saving
 * a blank clears the note. Keyed by the parent on the set, so it never shows
 * another set's note.
 */
export function SetNoteField({
  setNumber,
  initial,
  onSave,
  className = "",
}: {
  setNumber: number;
  initial: string;
  onSave: (value: string) => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(initial);
  const saved = useRef(initial);

  const commit = () => {
    setEditing(false);
    if (value.trim() === saved.current.trim()) return;
    saved.current = value.trim();
    setValue(value.trim());
    onSave(value);
  };

  if (editing) {
    return (
      <input
        autoFocus
        className={`field w-full px-3.5 py-2.5 text-sm ${className}`}
        value={value}
        maxLength={SET_NOTE_MAX}
        enterKeyHint="done"
        aria-label={`Note for set ${setNumber}`}
        placeholder={`Set ${setNumber} note — e.g. incline, it was hard`}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={commit}
      />
    );
  }

  const note = value.trim();
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      aria-label={note ? `Edit note for set ${setNumber}: ${note}` : `Add a note to set ${setNumber}`}
      className={`flex max-w-full items-center gap-1.5 self-start text-left text-sm transition ${
        note ? "text-ink" : "text-ink/60 hover:text-ink"
      } ${className}`}
    >
      <NoteIcon className={note ? "" : "opacity-60"} />
      <span className="truncate">{note || "+ Note"}</span>
    </button>
  );
}
