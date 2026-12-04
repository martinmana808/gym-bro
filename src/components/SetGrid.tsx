"use client";

import {
  blockLabel,
  formatSeconds,
  formatWeight,
  type RunnerBlock,
  type SetEntry,
} from "@/lib/workout";

const cellKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`;

/**
 * Whole-day grid: one row per exercise, one tappable cell per set.
 * Pure display — the parent decides what a tap means (jump / edit).
 */
export function SetGrid({
  blocks,
  entries,
  skippedKeys,
  activeKey,
  onCellTap,
}: {
  blocks: RunnerBlock[];
  entries: SetEntry[];
  /** Sets deliberately passed on — shown as a decision, not an empty gap. */
  skippedKeys?: ReadonlySet<string>;
  activeKey?: string | null;
  onCellTap: (exerciseId: string, setNumber: number) => void;
}) {
  const byKey = new Map(entries.map((e) => [cellKey(e.exerciseId, e.setNumber), e]));
  return (
    <div className="flex flex-col gap-4">
      {blocks
        .filter((b) => b.exercises.length > 0)
        .map((block) => (
          <div key={block.id} className="card p-3">
            {block.exercises.length > 1 && (
              <p className="mb-2 px-1 section-label">
                {blockLabel(block.exercises.length)}
              </p>
            )}
            {block.exercises.map((e) => (
              <div key={e.id} className="flex items-center gap-2 py-1">
                <span className="w-28 shrink-0 truncate text-sm font-medium">{e.name}</span>
                <div className="flex flex-1 gap-1.5 overflow-x-auto">
                  {Array.from({ length: e.sets }, (_, i) => {
                    const setNumber = i + 1;
                    const key = cellKey(e.id, setNumber);
                    const entry = byKey.get(key);
                    const active = activeKey === key;
                    const skipped = !entry && (skippedKeys?.has(key) ?? false);
                    return (
                      <button
                        key={setNumber}
                        type="button"
                        onClick={() => onCellTap(e.id, setNumber)}
                        className={`min-w-14 rounded-xl border px-2 py-2 text-center text-sm font-semibold metric transition ${
                          active
                            ? "border-transparent bg-ink text-canvas"
                            : entry
                              ? "border-transparent bg-ink/12 text-ink"
                              : skipped
                                ? "border-dashed border-ink/25 text-ink/60"
                                : "border-transparent bg-ink/6 text-ink/35"
                        }`}
                      >
                        {skipped
                          ? "skip"
                          : entry
                            ? entry.timeSeconds != null
                              ? formatSeconds(entry.timeSeconds)
                              : entry.weight != null
                                ? `${formatWeight(entry.weight, e.weightUnit)}×${entry.hitTarget ? "OK" : (entry.reps ?? "?")}`
                                : entry.hitTarget
                                  ? "OK"
                                  : `${entry.reps ?? "?"}`
                            : "·"}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}
