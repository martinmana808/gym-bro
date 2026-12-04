"use client";

import Link from "next/link";
import { addDay, startSession } from "@/app/actions";
import type { HubDay } from "@/db/queries";

/** Hub list of days for the selected week. Each row: name, a muscle/exercise
 * summary, Start (this day, this week), and a link into the day. Plus rename /
 * delete controls and an "+ Add day" button. */
export function DaysList({
  programId,
  selectedWeek,
  days,
  lastDoneDayId,
}: {
  programId: string;
  selectedWeek: number;
  days: HubDay[];
  lastDoneDayId: string | null;
}) {
  return (
    <div className="flex flex-col gap-3">
      {days.map((d) => (
        <DayRow
          key={d.id}
          programId={programId}
          selectedWeek={selectedWeek}
          day={d}
          isLastDone={d.id === lastDoneDayId}
        />
      ))}
      <form action={addDay.bind(null, programId)}>
        <button className="btn w-full border border-dashed border-ink/25 py-4 text-ink/60 transition hover:border-ink hover:text-ink">
          + Add day
        </button>
      </form>
    </div>
  );
}

function DayRow({
  programId,
  selectedWeek,
  day,
  isLastDone,
}: {
  programId: string;
  selectedWeek: number;
  day: HubDay;
  isLastDone: boolean;
}) {
  const dayHref = `/workouts/${programId}/days/${day.id}?week=${selectedWeek}`;
  const lastDone = day.lastDoneLabel;
  return (
    <div
      className={`card p-5 ${isLastDone ? "ring-1 ring-ink" : ""}`}
    >
      <Link href={dayHref} className="block">
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-semibold tracking-tight">{day.name}</h3>
            {isLastDone && (
              <span className="rounded-full bg-ink/12 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink">
                Last done
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm text-ink/60">
            {day.exerciseCount} exercise{day.exerciseCount === 1 ? "" : "s"}
            {day.sectionSummary && ` · ${day.sectionSummary}`}
          </p>
          <p className="mt-0.5 text-xs text-ink/60">
            {lastDone ? `Last done ${lastDone}` : "Not done yet"}
          </p>
      </Link>
      <div className="mt-3 flex items-center gap-2">
        {day.unfinishedSessionId ? (
          <Link
            href={`/sessions/${day.unfinishedSessionId}`}
            className="btn btn-primary flex-1 py-2.5"
          >
            Resume
          </Link>
        ) : (
          <form action={startSession.bind(null, day.id, day.cellVariationId ?? undefined)} className="flex-1">
            <button
              disabled={!day.cellVariationId}
              className="btn btn-primary w-full py-2.5"
            >
              Start
            </button>
          </form>
        )}
        <Link
          href={`/workouts/${programId}/days/${day.id}/edit?week=${selectedWeek}`}
          className="btn btn-ghost px-5 py-2.5 text-sm"
        >
          Edit
        </Link>
      </div>
    </div>
  );
}
