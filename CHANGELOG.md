# Changelog

## Unreleased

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

- **Life data as he finishes, and never silently.** The Mac job now runs
  every minute (`lifedata.mjs --live`, FIX ^qved01 merged) and writes a
  session's block about a minute after Finish instead of at 04:05 the next
  day. Every failed check leaves one dated line in the log with its reason,
  and one when it works again. After each check the Mac tells the app how it
  went, and the session page and History show it under each session: "Life
  data: escrito 21:56", "esperando a la Mac", "no se pudo escribir (motivo)".
  A session left open for days and finished later stays on its own day with
  the time he actually trained (37min, not 2514min); History and the session
  page count it the same way. Migration `0009_lifedata_status` adds
  `lifedata_writes` and `lifedata_mac`; nothing else changes. Card ^3t9m0z.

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
