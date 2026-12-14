// How long a finished session took, for History and the session summary.
//
// The same rule as the Life data file (activeEnd in scripts/lifedata.mjs,
// keep the two in step): a session left open and finished on a later visit —
// started 12/12 at 17:14, last set 17:51, Finish tapped 14/12 at 12:32 — ends
// at the last set before the gap, not two days later.

/** Nothing logged for this long (plus time paused) means the session was left open. */
export const LEFT_OPEN_AFTER_MS = 3 * 3600_000;

export function activeSpan(input: {
  startedAtMs: number;
  finishedAtMs: number;
  pausedMs: number;
  /** When each set was logged. */
  loggedAtMs: number[];
}): { durationSeconds: number; endedAtMs: number; leftOpen: boolean } {
  const { startedAtMs: start, finishedAtMs: finish, pausedMs } = input;
  const limit = LEFT_OPEN_AFTER_MS + pausedMs;
  const events = [...input.loggedAtMs, finish].filter((t) => t >= start).sort((a, b) => a - b);
  let end = start;
  for (const t of events) {
    if (t - end > limit) break;
    end = t;
  }
  if (end >= finish) {
    // An ordinary finish: paused stretches aren't workout time.
    return { durationSeconds: Math.max(0, (finish - start - pausedMs) / 1000), endedAtMs: finish, leftOpen: false };
  }
  // Left open: up to the last set before the gap. The pause isn't taken off,
  // because it may well have been the leaving.
  return { durationSeconds: Math.max(0, (end - start) / 1000), endedAtMs: end, leftOpen: true };
}

/** Seconds trained, from a session row and its logged sets. */
export const sessionDurationSeconds = (
  s: { startedAt: Date; finishedAt: Date; pausedMs: number },
  logs: { createdAt: Date }[],
) =>
  activeSpan({
    startedAtMs: s.startedAt.getTime(),
    finishedAtMs: s.finishedAt.getTime(),
    pausedMs: s.pausedMs,
    loggedAtMs: logs.map((l) => l.createdAt.getTime()),
  }).durationSeconds;
