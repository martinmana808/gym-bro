/**
 * Where the session runner goes after a set is saved. Pure, so the rules are
 * tested rather than eyeballed.
 *
 * Sets are addressed as "exerciseId#setNumber", in the order the runner walks
 * them. A set is *open* while it is neither logged nor skipped: a skip is a
 * decision already made, the same as a logged set.
 *
 * - A new set (or a skip): on to the next open set after it, wrapping round to
 *   an earlier one still open.
 * - A correction to a set that was already done (from the All sets grid, or
 *   ← Previous set): back to the set he was on when he went to correct it, if
 *   that one is still open; otherwise the first open set of the session. Never
 *   just "the next one in the list": after a correction that one is usually
 *   done too, and he was left hunting for his place.
 * - Nothing open: -1, which the runner shows as the finish screen, never an
 *   arbitrary set.
 */

export type KeySet = { has: (key: string) => boolean };

const isOpen = (key: string, logged: KeySet, skipped: KeySet) =>
  !logged.has(key) && !skipped.has(key);

/** Sets still waiting on a decision, in session order. */
export function openKeys(order: readonly string[], logged: KeySet, skipped: KeySet): string[] {
  return order.filter((k) => isOpen(k, logged, skipped));
}

/** The first open set at or after `from`, or -1. */
export function firstOpen(
  order: readonly string[],
  logged: KeySet,
  skipped: KeySet,
  from = 0,
): number {
  for (let i = Math.max(0, from); i < order.length; i++) {
    if (isOpen(order[i], logged, skipped)) return i;
  }
  return -1;
}

/** The next open set after `index`, wrapping round to the start; -1 when none is open. */
export function nextOpen(
  order: readonly string[],
  logged: KeySet,
  skipped: KeySet,
  index: number,
): number {
  const later = firstOpen(order, logged, skipped, index + 1);
  return later !== -1 ? later : firstOpen(order, logged, skipped);
}

/**
 * The set worth coming back to when he leaves the current one to look at
 * another: the current one, if it is still open. A set already done is not
 * "in progress", so there is nothing to come back to.
 */
export function resumePoint(
  current: string | null,
  logged: KeySet,
  skipped: KeySet,
): string | null {
  return current != null && isOpen(current, logged, skipped) ? current : null;
}

/**
 * Where to go once a set that was already done has been corrected: the set he
 * was on (`returnTo`) if it is still open, else the first open set of the
 * session, else -1 for the finish screen.
 */
export function afterCorrection(
  order: readonly string[],
  logged: KeySet,
  skipped: KeySet,
  returnTo: string | null,
): number {
  if (returnTo != null && isOpen(returnTo, logged, skipped)) {
    const i = order.indexOf(returnTo);
    if (i !== -1) return i;
  }
  return firstOpen(order, logged, skipped);
}

/**
 * The logged and skipped sets once `key` is saved, without touching the
 * inputs. Logging a skipped set takes the skip back. A correction (the set was
 * already logged) replaces its numbers and nothing else: the same sets stay
 * done, the same stay open, in the same order.
 */
export function withSaved<T>(
  logged: ReadonlyMap<string, T>,
  skipped: ReadonlySet<string>,
  key: string,
  entry: T,
): { logged: Map<string, T>; skipped: Set<string>; correction: boolean } {
  const correction = logged.has(key);
  const nextSkipped = new Set(skipped);
  nextSkipped.delete(key);
  return { logged: new Map(logged).set(key, entry), skipped: nextSkipped, correction };
}
