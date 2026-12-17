# Changelog

## Unreleased

- **Percentages per exercise and per set.** The end-of-session screen breaks
  the whole workout down: the session's completion stays on top, and under
  Sets every exercise shows its own percentage, with each set on its own line
  (`Set 2 · 40×8 · 80%`). All three use the same rule as the session figure,
  the weight × reps you did against the target (the plan's weight, or last
  session's), so the sets add up to the exercise and the exercises to the
  session. A planned set never done is listed as "not done · 0%"; an exercise
  with no target (to failure) shows "—". Fixing a set with Edit sets updates
  its numbers straight away. No labels, just the percentage.

- **Round number buttons.** The weight, reps and time buttons in the session
  are perfect circles now, not tall ovals: each is as wide as its fifth of the
  row and exactly as tall, up to 56px, still five across with the arrows on
  any phone. The number sits in the exact centre, with the plan's dot under
  it. On a 320px phone (an iPhone with Display Zoom) the numbers shrink with
  the circle instead of spilling out of it.
- **"Set updated".** Saving a correction to a set already logged (from All
  sets, ← Previous set, or Edit sets in History) shows a short toast, "✓ Set
  updated", just above the bottom bar, and fades out after 2 seconds. You
  stay where you were: the runner is back on the set you were doing, History
  stays on the same session in edit mode. Nothing on the page moves when it
  comes or goes. Logging a new set shows no toast.
- **Reps with one tap.** Weight, reps and time are no longer a field that
  opens a wheel: each is a row of big numbers with the set's target in the
  middle and already picked (`10 11 [12] 13 14`). A tap picks a number; a
  swipe, or the arrows at either side, shows the rest (4 at a time, so one
  number from before stays on screen). Correcting a set opens on what was
  logged. The plan's numbers carry a dot, so the target still shows after
  picking another. Weight steps 2.5 kg (± 2.5 / ± 5 on screen) or 1 brick,
  with "—" for no weight; time steps 5 s. A rep range opens on its top, as
  the form already did, with every number of the range dotted; the range's
  quick-log buttons are gone, the row does their job. A set to failure opens
  on last time's reps; never done before, it picks nothing and Log set waits
  for a tap instead of saving a guess. The button says what it will save
  ("Log set · 60 kg × 13"). Same rows in the History set editor. The wheel
  stays only in the workout builder. Card ^kvfn1x.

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
