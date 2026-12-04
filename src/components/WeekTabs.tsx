"use client";

import Link from "next/link";
import { useState } from "react";
import { addWeek, renameWeek, deleteWeek } from "@/app/actions";

/** Week selector for a workout. Links set `?week=<position>`; the edit control
 * at the end of the row renames (program-wide) or deletes the selected week. */
export function WeekTabs({
  programId,
  weeks,
  selectedWeek,
  basePath,
}: {
  programId: string;
  weeks: { position: number; name: string }[];
  selectedWeek: number;
  /** Path the tabs link to, e.g. `/workouts/<id>` or `/workouts/<id>/days/<dayId>`. */
  basePath: string;
}) {
  const [editing, setEditing] = useState(false);
  const active = weeks.find((w) => w.position === selectedWeek);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {weeks.map((w) => (
            <Link
              key={w.position}
              href={`${basePath}?week=${w.position}`}
              className={`rounded-full px-4 py-2 text-sm transition ${
                w.position === selectedWeek
                  ? "bg-ink font-semibold text-canvas"
                  : "bg-ink/6 text-ink hover:bg-ink/12"
              }`}
            >
              {w.name}
            </Link>
          ))}
          <form action={addWeek.bind(null, programId, selectedWeek)}>
            <button
              className="rounded-full border border-dashed border-ink/25 px-4 py-2 text-sm text-ink/60 transition hover:border-ink hover:text-ink"
              title="Copy the current week forward"
            >
              + Week
            </button>
          </form>
        </div>
        {/* Week-level edit, matching the workout and day headers. */}
        {active && !editing && (
          <button
            onClick={() => setEditing(true)}
            className="shrink-0 rounded-full px-2.5 py-1.5 text-xs font-medium text-ink/60 transition hover:text-ink"
          >
            Edit
          </button>
        )}
      </div>

      {active && editing && (
        <div className="flex flex-wrap items-center gap-3">
          <form
            action={async (fd: FormData) => {
              await renameWeek(programId, selectedWeek, String(fd.get("name") ?? ""));
              setEditing(false);
            }}
            className="flex items-center gap-2"
          >
            <input
              name="name"
              defaultValue={active.name}
              autoFocus
              aria-label="Week name"
              className="field w-32 px-3 py-1.5 text-sm"
            />
            <button className="text-sm font-medium text-ink">Save</button>
          </form>
          <div className="flex items-center gap-3 text-xs text-ink/60">
            {weeks.length > 1 && (
              <form
                action={deleteWeek.bind(null, programId, selectedWeek)}
                onSubmit={(e) => {
                  if (
                    !confirm(
                      `Delete "${active.name}" for every day, including its logged sessions? This cannot be undone.`,
                    )
                  )
                    e.preventDefault();
                }}
              >
                <button className="transition hover:text-alert">Delete week</button>
              </form>
            )}
            <button onClick={() => setEditing(false)} className="transition hover:text-ink">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
