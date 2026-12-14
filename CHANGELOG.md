# Changelog

## Unreleased

- **Saving a correction brings you back to where you were.** Fixing a set
  that was already done (from the All sets grid or ← Previous set) used to
  jump to the next set in the list, usually done too. Now it goes back to the
  set you were working on; if there wasn't one, to the first unfinished set;
  with everything done, to the finish screen. A correction starts no rest and
  never reopens a set. With every set done, tapping one in the grid now opens
  it for editing instead of staying on the finish screen. After a new set, the
  runner also steps over sets already done, wrapping round to any earlier one
  still open. Card ^9ae9ie.

- **Completion counts volume** (weight × reps) for every weighted set. An
  exercise with no target weight used to be scored on reps alone, so a
  heavier set with fewer reps read as less work; it is now measured against
  the weight of the same set last session (or that session's heaviest set).
  Only with no weight to go on at all does it still count reps.

- **Per-set notes** replace the one note per exercise. Each set in a session
  gets its own optional one-line note, entered with one tap and marked with a
  small icon wherever sets are shown. Notes are for that session only.
  Migration `0008_per_set_notes` copies every existing per-exercise note onto
  set 1 of the same exercise; the old `session_notes` table is kept untouched.
  Notes queued offline by an older build still upload, onto set 1. The CSV
  export's last column is now `set_note`, and `Gym-bro.md` puts each note on
  its own set's line.

## v1.0.0 — 2026-08-13

First version used for real training, day in and day out.

### Planning
- Workouts as a **Days × Weeks** grid: a program has days, each day has a
  variation per week. Weeks are aligned positions, not copies of a plan.
- Exercises with a set count and a target: fixed reps, a rep range, to failure,
  or a duration. Weight in kg or machine "bricks".
- **Supersets and trisets** — 2–3 exercises performed back to back, rest after
  each round.
- Muscle-group sections (Pecho, Biceps, …) within a day.
- Later weeks open a **numbers-only editor**: same exercises, prefilled
  sets/weight/reps. The first week owns the exercise list.
- CSV import for a whole program, CSV export of every logged set.

### Training
- Session runner: one set at a time, pre-filled with the plan's target, wheel
  pickers for weight and reps, per-exercise notes for the day.
- Sets that match the plan are marked as hit automatically.
- Rest countdown with +30s and skip, screen wake lock, beep and vibration.
- **Rest-timer push notifications** — the server holds the timer, so a
  backgrounded PWA on iOS still gets buzzed when rest is up.
- **Pause / resume** a session; paused time is excluded from the duration.
- **Session widget** on every page: current exercise, target, superset
  position, live rest countdown, progress bar. One tap back into the workout.
- All-sets grid to jump to any set.

### History
- Spreadsheet view: rows are exercises, columns are past sessions.
- Per-day history table with targets and what was actually lifted.

### Platform
- Installable PWA, iOS safe-area aware, dark only.
- Google sign-in, plus a dev login for local use.
- Next.js App Router on Vercel, Drizzle over Postgres (PGlite locally).
