"use client";

import { useState } from "react";
import { renameProgram, duplicateProgram } from "@/app/actions";

/**
 * The workout-level Edit, mirroring the day screen's: a button top-right that
 * opens renaming, with the other workout-wide actions alongside it rather than
 * loose on the page.
 */
export function HubActions({ programId, name }: { programId: string; name: string }) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="btn btn-ghost shrink-0 px-5 py-2 text-sm"
      >
        Edit
      </button>
    );
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <form
        action={async (fd: FormData) => {
          await renameProgram(programId, String(fd.get("name") ?? ""));
          setOpen(false);
        }}
        className="flex items-center gap-2"
      >
        <input
          name="name"
          defaultValue={name}
          autoFocus
          aria-label="Workout name"
          className="field w-40 px-3 py-1.5 text-sm"
        />
        <button className="text-sm font-medium text-ink">Save</button>
      </form>
      <div className="flex items-center gap-3 text-xs text-ink/60">
        <form action={duplicateProgram.bind(null, programId)}>
          <button className="transition hover:text-ink">Duplicate</button>
        </form>
        <button onClick={() => setOpen(false)} className="transition hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}
