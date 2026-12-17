# 🏋️ Gym Bro

Your workout routine, tracked set by set — a mobile-first replacement for the
gym spreadsheet. Define workouts (exercises, sets, reps, rest), run them at the
gym with a rest countdown and workout timer, and compare what you did against
what you planned, session by session.

## Features

- **Workout builder** — free-text exercises with a set count and a target:
  fixed reps, a rep range (10–15), to failure, or a duration (time exercises).
- **Supersets & trisets** — group 2–3 exercises into a block performed
  back-to-back with no rest in between; rest comes after each round.
- **Rest timer** — one default rest time per workout, overridable per exercise.
  A circular countdown runs after every set/round, with +30s and skip.
- **Session runner** — start a workout, log weight × reps (or seconds) per set,
  see your target and what you lifted last session, finish to stamp the total
  workout duration. Interrupted sessions can be resumed. Correct a done set
  from the all-sets grid and saving takes you back to the set you were on
  (or the first unfinished one; with everything done, the finish screen),
  with a short "Set updated" toast so you know it went in. Editing a set in
  History shows the same toast and leaves you where you were.
  Each number is a row of big buttons, not a picker: the set's target in the
  middle and already picked (`10 11 [12] 13 14`), one tap picks another, a
  swipe or the arrows at the sides show more. Correcting a set opens on what
  was logged. Weight works the same way, in 2.5 kg (or 1 brick) steps.
- **Per-set notes** — tap "+ Note" on any set for one optional line about
  that set only: "incline" when the flat bench was taken, "it was hard" on the
  last one. Sets with a note carry a small note icon in the all-sets grid and
  in History. Notes belong to that session and never carry into the next one.
  They go through the offline outbox like a set, and show at the end of their
  set's line in the Life data `Gym-bro.md` export.
- **Session note** — on the way out of a workout, one free-text note about the
  whole day: "20min cardio", "two extra chest exercises". It travels with the
  finish, so a session finished with no signal keeps it, and it can be changed
  afterwards from the session in History.
- **Completion, broken down** — a finished session shows how much of the
  plan you did: one percentage for the session, one for each exercise, and
  one for each set (`Set 2 · 40×8 · 80%`), all from weight × reps against the
  target (the plan's weight, or last session's). Over 100% means you beat it.
- **History** — the spreadsheet view, live: rows are exercises, columns are
  past sessions, cells are the sets you logged (`80×8 · 80×8 · 80×6`).
- **Life data status** — under a finished session, and under each session in
  History, one small line says whether its block made it into Life data:
  "Life data: escrito 21:56", "Life data: esperando a la Mac" or "Life data:
  no se pudo escribir (la Mac no llega a la base)". Right after Finish the line
  keeps asking, and turns into "escrito" on its own about a minute later.
- **Rest-timer push notifications** — install it to your iPhone home screen and
  get buzzed when rest is up, even with the app closed. iOS can't schedule a
  local notification, so the server holds the timer and pushes when it elapses.
  Setup and the home-screen/widget options: [`docs/ios-home-screen.md`](docs/ios-home-screen.md).
- **Google login** via Auth.js, with a zero-config dev login for local use.

## Getting started (local)

```bash
npm install
npm run dev
```

That's it — no database to install. Locally the app uses
[PGlite](https://pglite.dev) (embedded Postgres stored in `./.pglite`),
migrated automatically on boot. Open http://localhost:3000 and use
**Dev login** (available outside production only).

Optional: `npm run seed:demo` (with the dev server stopped) seeds a demo
"Push Day" workout with one week of history for the dev user.

`.env.local` needs an `AUTH_SECRET` (one was generated at scaffold time;
create one with `openssl rand -base64 32` if missing).

## Google sign-in

1. Create an OAuth client at https://console.cloud.google.com/apis/credentials
   (type: Web application).
2. Add the redirect URI: `<your-origin>/api/auth/callback/google`
   (e.g. `http://localhost:3000/api/auth/callback/google`).
3. Set in `.env.local` (and in Vercel for production):

```
AUTH_GOOGLE_ID=...
AUTH_GOOGLE_SECRET=...
```

## Deploying to Vercel

1. Provision a Postgres database (Neon via the Vercel Marketplace works well)
   and set `DATABASE_URL`.
2. Set `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`.
   For push, also generate a VAPID keypair (`npx web-push generate-vapid-keys`)
   and set `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
   Without them the notification card simply doesn't appear.
3. Apply the schema once: `DATABASE_URL=... npm run db:migrate`.
4. `vercel deploy` (or connect the repo).

The dev login is disabled automatically in production builds; only Google
sign-in is offered there.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server (PGlite, auto-migrated) |
| `npm test` | Unit tests for the domain logic (`src/lib`) |
| `npm run db:generate` | Generate a new SQL migration after editing `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` (production) |
| `npm run seed:demo` | Seed demo data into the local PGlite db |
| `npm run lifedata -- --dry-run` | Print the Life data blocks for the last 8 closed days, writing nothing |
| `npm run lifedata -- --live --dry-run` | What a `--live` check would append now, writing nothing |
| `node scripts/backup-db.mjs` | JSON copy of every table of `LIFEDATA_DATABASE_URL` into `.backups/` (read only) |

## Life data

A job on the Mac writes one block per training day to `Gym-bro.md` in
Martin's Google Drive folder *Life data*, where every app he uses writes its
own file and a Claude session reads the folder to say how his week went. The
block is written as soon as he taps **Finish**, not the next morning.

A summary line on top, then everything the app holds for that day underneath.

```
2026-11-12 · workout: Pequeño Putarraco · day: Day 2 · at: 20:58 · duration: 57min · done: 88% · sets: 23/26 · reps: 262 · volume: 8,280kg · muscles: Espalda, Triceps · ended: 21:55
  - done: Remo alto · 3 sets · 27 reps · 1,958kg · target: 3 × 10 reps @ 45kg
    - set 1 · 72.5kg × 10 reps · 21:00
    - set 2 · 72.5kg × 10 reps · 21:04
    - set 3 · 72.5kg × 7 reps · 21:06
  - skipped exercise: Dominadas neutras (3 sets)
```

A detail line starts with two spaces and `- `, a sub-detail with four — the
format the whole *Life data* folder uses.

- The session's own note is the first detail line of the block (`- note: …`),
  above the exercises, because it is about the day rather than any one of them.
- Every set is a row of `set_logs` as it stands: weight in the unit it was
  logged in, the reps he actually did, `target hit` where the app saved that
  flag, the minute it was logged, and `not logged` for a planned set he never
  reached. Nothing is derived or guessed.
- `scripts/lifedata.mjs` reads the day's rows and appends. Pure parts are
  unit-tested in `scripts/lifedata.test.mjs`; the database is only ever read,
  inside a `read only` transaction.
- `volume:` is kilos only, matching the History screen: a machine measured in
  bricks has no honest kilo figure, so those sets add nothing to the total and
  their own line carries the setting instead (`load: 6 bricks`).
- `muscles:` is the divider above a group of exercises in the workout
  (`exercises.section_name` — "PIERNAS", "HOMBROS"), busiest first. It is his
  own word for the group, so nothing is translated or guessed. An exercise
  under no divider shows up as `unmapped: <name>`; give it one.
- A day runs 04:00–03:59 Buenos Aires, so a workout at 01:00 belongs to the
  day before. The file is append-only; the last block for a date is the true
  one. If a day's data changes, a fresh block is appended rather than the old
  one edited.
- **As he finishes** (`lifedata.mjs --live`, run by launchd every minute):
  the database is asked every 30 minutes; once it shows a session under way
  (something logged in the last 3 hours), every minute, so the block lands
  about a minute after Finish. A session still under way is never written.
  Most runs only read `~/Library/Application Support/gym-bro/lifedata.json`
  and stop, so the database can sleep between checks.
- **A second session the same day** appends a fresh block for that date with
  `sessions: 2` on the summary line (totals of both) and a `session 1` /
  `session 2` line each with its own `at:` and `ended:`. The first block stays
  in the file and the first session is in the new one too, so nothing is lost.
- **No signal at the gym**: the phone keeps the finish in its outbox and
  uploads it when it has signal; the next check writes it. **No connection on
  the Mac**, or Drive not there: the check logs why and tries again 5 minutes
  later. **Mac asleep**: the first tick after it wakes looks straight away.
- **A session left open for days** (started 12/12, the last sets typed in and
  Finish tapped on 14/12) stays on its own day. It ends at the last thing
  logged before a gap of more than 3 hours (plus any time paused), so
  `duration:` is the part he trained — 37min, not 2514 — and the summary line
  says when the Finish really came: `ended: 17:51 · left open: finished
  2026-12-14 12:32`. The sets typed in later are still listed, at their own
  minute. History and the session page count the duration the same way
  (`src/lib/sessionDuration.ts`). `--live` re-checks the day of any session
  finished in the last 24 hours, so such a day is rewritten at once.
- **Failures are never silent.** Every failed check leaves one dated line in
  the log (`FAILED (attempt 3 failing since 14:57): connect ECONNREFUSED … —
  nothing written, next try 15:12`), and the check that works again leaves
  one (`recovered after 3 failed attempts since 14:57`).
- **The app is told after every check.** `--live` POSTs how it went to
  `LIFEDATA_STATUS_URL` (the app's `/api/lifedata/status`) with
  `LIFEDATA_STATUS_TOKEN`: which finished sessions are in the file, or why
  nothing could be written. The app keeps it in `lifedata_writes` (a row per
  session written) and `lifedata_mac` (the Mac's last check) and draws the
  status line from them. Through the app rather than straight into the
  database, so a database the Mac can't reach is still reported, and the
  script itself still only ever reads the database. Without the two settings
  the Mac just doesn't report and the app shows no line; with the token unset
  on the server the endpoint answers 404. Before the `0009` migration the app
  shows no line and the endpoint answers 503, which the Mac logs.
- **Nightly**: the first run after 04:05 also re-checks the 8 closed days, as
  the old 04:05 job did. A closed day keeps an unfinished session
  (`status: unfinished`); the day still open shows finished sessions only.
- `launchctl` job `com.martinmana.gym-bro.lifedata`
  (`scripts/com.martinmana.gym-bro.lifedata.plist`), logging to
  `~/Library/Logs/gym-bro-lifedata.log` — only what it wrote and what failed.
  Drive for desktop syncs the file up, so there is no Drive API and no
  credential. `npm run lifedata -- --live --dry-run` shows what a check would
  write now, without writing.
- The connection string lives in `.env.lifedata` as `LIFEDATA_DATABASE_URL`.
  **Not** `DATABASE_URL`: `src/db/index.ts` switches to that Postgres the
  moment the variable exists, and `npm run dev` would then be editing
  production. The same file holds `LIFEDATA_STATUS_URL` and
  `LIFEDATA_STATUS_TOKEN`; the token is also set in Vercel (production) as
  `LIFEDATA_STATUS_TOKEN`.

### Switching it on (production)

Once per machine, from the main folder, after this is merged. Nothing here
deletes anything; the backup is a JSON copy of every table.

1. Back up production: `node scripts/backup-db.mjs` (reads
   `LIFEDATA_DATABASE_URL`, writes `.backups/gym-bro-prod-<date>-pre0009.json`).
2. Migrate: `DATABASE_URL="<the Neon URL>" npm run db:migrate` — adds
   `lifedata_writes` and `lifedata_mac`, touches nothing else.
3. Make a token and give it to both sides:
   `openssl rand -hex 32`, then `vercel env add LIFEDATA_STATUS_TOKEN
   production`, and in `.env.lifedata`
   `LIFEDATA_STATUS_URL=https://gym-bro-pi.vercel.app/api/lifedata/status` and
   `LIFEDATA_STATUS_TOKEN=<the same token>`.
4. Push `main` (Vercel deploys it with the token). Once it is live,
   `curl -s -o /dev/null -w '%{http_code}\n' -X POST
   https://gym-bro-pi.vercel.app/api/lifedata/status` says `401` (the
   endpoint is there and wants the token); `404` means the deploy has no token.
5. Install the job (the comment at the top of the plist has the three lines).
6. Check: `tail -f ~/Library/Logs/gym-bro-lifedata.log` shows the first run
   appending; History shows "Life data: escrito …". The first run re-checks
   the 8 closed days, so a stale block (the 12/12 one that said 2514min) gets
   a corrected one after it — the last block for a date is the true one.

## How it's put together

- **Next.js App Router** — server components for reads, server actions
  (`src/app/actions.ts`) for all mutations, with per-user ownership checks.
- **Drizzle ORM** (`src/db/schema.ts`) — `workouts → blocks → exercises`
  for the plan; `sessions → set_logs` for what you actually did. Logs are
  upserted on `(session, exercise, set)` so re-logging a set replaces it.
- **Domain logic** (`src/lib/workout.ts`) — flattening a workout into the
  ordered runner steps (sets, supersets rounds, rest insertion) is pure and
  unit-tested.
- **Two colours, no more** (`src/app/globals.css`) — the whole app is one
  INK (`#0a0a0a`) on one BACKGROUND (`#e8fe53`), light mode only. Every grey,
  divider, disabled state and empty track is the ink at 60 / 35 / 25 / 12 / 6
  percent; there is no third colour and no accent. Change `--color-ink` and
  `--color-canvas` and the app changes its whole look. Red (`text-alert`) is
  the one exception, for errors and destructive actions, as a word or a dot —
  never a background. States that used to be colour-coded (resting, done,
  over the plan) now say so in words, in weight, or in a solid ink pill.
- Design notes: `docs/superpowers/specs/2026-07-03-gym-bro-design.md`.
