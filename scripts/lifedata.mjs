#!/usr/bin/env node
/**
 * Life data — one block per training day into Martin's Drive folder "Life data".
 *
 * The folder holds one markdown file per app; a Claude session reads the folder
 * to say how his days went. This writes `Gym-bro.md`:
 *
 *   2026-11-12 · workout: … · at: 20:58 · duration: 57min · done: 88% · sets: 23/26 · reps: 212 · volume: 8,450kg · muscles: Espalda, Triceps
 *     - done: Remo alto · 3 sets · 30 reps · 1,350kg
 *     - skipped exercise: Dominadas neutras (3 sets)
 *
 * It runs on this Mac under launchd, where Google Drive for desktop mounts the
 * folder as ordinary files — a plain append, no Drive API and no credential.
 *
 * The database is read ONLY: every query runs inside a `read only` transaction,
 * so a mistake in here cannot write to production.
 *
 * Usage:
 *   node scripts/lifedata.mjs --dry-run          # print the blocks, write nothing
 *   node scripts/lifedata.mjs                    # yesterday + the 7 days before it
 *   node scripts/lifedata.mjs --days 30          # the first run's backfill
 *   node scripts/lifedata.mjs --where            # print the folder this Mac resolves to
 *   node scripts/lifedata.mjs --live             # what launchd runs every minute (below)
 *   node scripts/lifedata.mjs --live --dry-run   # check now, print, write nothing
 *
 * `--live` writes a session's block as soon as he taps Finish, instead of the
 * next morning. launchd runs it every minute; most runs only read a small
 * state file and stop, because asking the database every minute would keep
 * it awake all day. It asks every half hour; once it sees a session under way
 * it asks every minute until that session is finished, and appends the day's
 * block then. A second session the same day appends a fresh block for the
 * date with both sessions in it, each with its own times, so the first is
 * never lost and the day's summary line totals the two. Once a day, after
 * 04:05, the same run does the old nightly job: the 8 closed days re-checked.
 * A phone with no signal keeps the finish in its outbox until it uploads; a
 * Mac with no connection just tries again a few minutes later.
 *
 * A failure is never silent. Every failed check leaves one dated line in the
 * log with the reason, and the check that works again leaves one saying so.
 * After every check `--live` also tells the app how it went (POST to
 * LIFEDATA_STATUS_URL with LIFEDATA_STATUS_TOKEN): which finished sessions are
 * in the file, or why nothing could be written. The app keeps that in its own
 * database and shows it under each session: "Life data: escrito 21:56",
 * "esperando a la Mac", "no se pudo escribir (…)". It goes through the app,
 * not straight into the database, so a database the Mac can't reach is still
 * reported, and so this script still never writes to the database at all.
 *
 * A session left open for days and finished later (started on the 12th,
 * finished on the 14th) stays on its own day and ends at the last set before
 * the trail went cold — see `activeEnd` — instead of counting two days.
 *
 * The connection string lives in `.env.lifedata` as LIFEDATA_DATABASE_URL —
 * deliberately NOT named DATABASE_URL in a file Next.js reads, because
 * src/db/index.ts switches to that Postgres the moment DATABASE_URL exists and
 * `npm run dev` would then be editing production.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

export const SEP = " · ";
export const TZ = "America/Argentina/Buenos_Aires";
export const FILE_NAME = "Gym-bro.md";
export const FOLDER_NAME = "Life data";
/** Martin's day runs 04:00 to 03:59, so a 01:00 workout belongs to the day before. */
export const DAY_STARTS_AT_HOUR = 4;

/** `--live`: how often to ask the database while nothing is going on. */
export const IDLE_EVERY_MS = 30 * 60_000;
/** `--live`: while a session is under way — every launchd tick (one a minute). */
export const WATCH_EVERY_MS = 50_000;
/** A session with nothing logged for this long is not being watched any more. */
export const WATCH_FOR_MS = 3 * 3600_000;
/** After a failed check (no connection, Drive not there), try again this soon. */
export const RETRY_EVERY_MS = 5 * 60_000;
/**
 * launchd runs it every minute while the Mac is awake, so a longer gap since
 * the last tick means it was asleep or off: it looks straight away instead of
 * waiting out the half hour, because a session may have been finished meanwhile.
 */
export const SLEPT_AFTER_MS = 5 * 60_000;
/** The nightly re-check waits until 04:05, like the job it replaces. */
export const NIGHTLY_AFTER_MS = 5 * 60_000;
/** Closed days the nightly re-check covers: yesterday and the 7 before it. */
export const NIGHTLY_DAYS = 8;
/**
 * Nothing logged for this long (plus any time paused) means the session was
 * left open, not trained: it ends at the last thing logged before the gap.
 */
export const LEFT_OPEN_AFTER_MS = 3 * 3600_000;
/**
 * `--live` also re-checks the day of any session finished this recently, so a
 * session started on an earlier day and finished today is rewritten now, not
 * only by the nightly re-check.
 */
export const RECENTLY_FINISHED_MS = 24 * 3600_000;

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// ---------------------------------------------------------------- time

const parts = (date, tz = TZ) => {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const got = {};
  for (const p of f) got[p.type] = p.value;
  return got;
};

/**
 * The date of the *life day* a timestamp belongs to. Shifting the instant back
 * four hours and then reading it in Buenos Aires does the whole 04:00 rule:
 * 01:00 Wednesday becomes 21:00 Tuesday, 05:00 stays on its own day.
 */
export function lifeDate(date, tz = TZ) {
  const shifted = new Date(date.getTime() - DAY_STARTS_AT_HOUR * 3600_000);
  const p = parts(shifted, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Wall-clock HH:MM in Buenos Aires — the real time, not the shifted one. */
export function localTime(date, tz = TZ) {
  const p = parts(date, tz);
  return `${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}

/** The instant a life day begins: 04:00 Buenos Aires on that date. */
export function dayStart(dateStr, tz = TZ) {
  // Fixed offsets would be wrong if Argentina ever brings back DST, so find the
  // offset by asking the zone what a guessed instant reads as.
  const guess = Date.parse(`${dateStr}T0${DAY_STARTS_AT_HOUR}:00:00Z`);
  const p = parts(new Date(guess), tz);
  const asRead = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  return new Date(guess + (guess - asRead));
}

/** Dates of the `count` closed life days ending with the one before `today`. */
export function recentDays(nowDate, count, tz = TZ) {
  const today = lifeDate(nowDate, tz);
  const out = [];
  for (let i = count; i >= 1; i--) {
    const d = new Date(dayStart(today, tz).getTime() - i * 86_400_000 + 3600_000);
    out.push(lifeDate(d, tz));
  }
  return out;
}

export const minutesOf = (ms) => Math.max(0, Math.round(ms / 60_000));

/** "2026-12-14 12:32", Buenos Aires — a moment on another day than the block's. */
export function localDateTime(date, tz = TZ) {
  const p = parts(date, tz);
  return `${p.year}-${p.month}-${p.day} ${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}

/**
 * Where a session really ended. Walk what was logged (each set, and the
 * finish) in time order from the start; a gap of more than
 * LEFT_OPEN_AFTER_MS, plus whatever time it spent paused, means it was left
 * open there, and it ends at the last thing logged before the gap. The 12/12
 * session that was finished on 14/12 at 12:32 ends at its last set on the
 * 12th: the sets typed in on the 14th still belong to it (and are listed), but
 * the two days in between are not training.
 *
 * `leftOpen` is only ever true for a finished session whose finish came after
 * such a gap. An ordinary finish — the finish within the window of the last
 * set — keeps its own time exactly, as before.
 */
export function activeEnd({ startedAt, times = [], finishedAt = null, pausedMs = 0 }) {
  const start = startedAt.getTime();
  const limit = LEFT_OPEN_AFTER_MS + (pausedMs ?? 0);
  const events = times
    .filter(Boolean)
    .map((t) => t.getTime())
    .concat(finishedAt ? [finishedAt.getTime()] : [])
    .filter((t) => t >= start)
    .sort((a, b) => a - b);
  let end = start;
  for (const t of events) {
    if (t - end > limit) break;
    end = t;
  }
  if (finishedAt) {
    return end >= finishedAt.getTime()
      ? { endedAt: finishedAt, leftOpen: false }
      : { endedAt: new Date(end), leftOpen: true };
  }
  return { endedAt: events.length ? new Date(end) : null, leftOpen: false };
}

/**
 * Minutes trained. Time paused is taken off, except for a session left open:
 * there the pause may well have been the leaving, and taking it off the part
 * that was trained would make it shorter than it was (the 12/12 session had
 * 84 minutes paused against 37 minutes of sets).
 */
export const activeMinutes = (s) =>
  minutesOf(s.endedAt.getTime() - s.startedAt.getTime() - (s.leftOpen ? 0 : s.pausedMs));

// ---------------------------------------------------------------- the block

/**
 * One session's worth of fields, in the order Martin asked for them.
 * `status: unfinished` only appears when the session was never finished — its
 * end is then the last set he logged, which is the honest guess.
 */
export function sessionFields(s) {
  const fields = [
    `workout: ${s.program}`,
    `day: ${s.day}`,
    `at: ${localTime(s.startedAt)}`,
    `duration: ${activeMinutes(s)}min`,
    `done: ${percent(s.logged, s.planned)}%`,
    `sets: ${s.logged}/${s.planned}`,
    `reps: ${s.reps}`,
    `volume: ${kg(s.volume)}`,
    ...muscleFields(s.exercises),
  ];
  // Added after the fields he already had, so nothing above shifts.
  if (s.finished) fields.push(`ended: ${localTime(s.endedAt)}`);
  if (!s.finished) fields.push("status: unfinished");
  // Left open and finished on a later visit: `ended:` is the last set before
  // the gap, and this says when the Finish itself came, so nothing is hidden.
  if (s.finished && s.leftOpen && s.finishedAt) {
    fields.push(`left open: finished ${localDateTime(s.finishedAt)}`);
  }
  return fields;
}

export const percent = (logged, planned) =>
  planned > 0 ? Math.round((logged / planned) * 100) : 0;

/** Kilos, grouped the way he writes them: 8450 -> "8,450kg". */
export const kg = (n) => `${Math.round(n ?? 0).toLocaleString("en-US")}kg`;

/**
 * `muscles:` — what the session actually trained, the busiest first.
 *
 * The muscle is the divider he already writes above a group of exercises in
 * the app ("PIERNAS", "HOMBROS"), stored on each exercise as `section_name`.
 * It is his own word for the group, so nothing here guesses or translates.
 * Only sets he logged count: an exercise he skipped trained nothing. Ties go
 * to whichever came first in the workout, so the same session always renders
 * the same string and a re-run has nothing to append.
 *
 * An exercise sitting under no divider can't be attributed to anything, so it
 * is named on the line as `unmapped:` — a nudge to give it one, rather than a
 * silent guess.
 */
export function muscleFields(exercises) {
  const sets = new Map();
  const firstAt = new Map();
  const unmapped = [];
  exercises.forEach((e, i) => {
    if (e.logged <= 0) return;
    const muscle = e.section?.trim();
    if (!muscle) {
      if (!unmapped.includes(e.name)) unmapped.push(e.name);
      return;
    }
    sets.set(muscle, (sets.get(muscle) ?? 0) + e.logged);
    if (!firstAt.has(muscle)) firstAt.set(muscle, i);
  });

  const ordered = [...sets.entries()]
    .sort((a, b) => b[1] - a[1] || firstAt.get(a[0]) - firstAt.get(b[0]))
    .map(([muscle]) => muscle);

  const fields = [];
  if (ordered.length) fields.push(`muscles: ${ordered.join(", ")}`);
  if (unmapped.length) fields.push(`unmapped: ${unmapped.join(", ")}`);
  return fields;
}

/**
 * A line per exercise he actually did, with every set he logged underneath it.
 *
 * The exercise line is the total; the sub-lines are the rows themselves, in
 * set order, exactly as the app stored them — weight, reps, the minute it was
 * logged. A planned set with no row is listed as `not logged`, so the
 * numbering is complete and you can see which one he stopped at.
 *
 * `0kg` is the truth for a bodyweight pull-up. It is also what a machine
 * measured in bricks has to say, because nothing here knows what a brick
 * weighs — so those lines carry the setting they were on instead of
 * pretending the work was nothing.
 */
export function doneLines(exercises) {
  return exercises
    .filter((e) => e.logged > 0)
    .map((e) => {
      const parts = [
        `done: ${e.name}`,
        `${e.logged} ${e.logged === 1 ? "set" : "sets"}`,
        `${e.reps} reps`,
        kg(e.volume),
      ];
      if (e.unit !== "kg" && e.maxWeight != null) {
        parts.push(`load: ${trim(e.maxWeight)} ${e.unit}`);
      }
      const target = targetOf(e);
      if (target) parts.push(`target: ${e.sets} × ${target}`);
      return { line: parts.join(SEP), sub: setLines(e) };
    });
}

/**
 * What the plan asked of one exercise, in the app's own words — a fixed rep
 * count, a range, to failure, or a time. The target weight rides along when
 * one is set.
 */
export function targetOf(e) {
  let target;
  if (e.measurement === "time") target = `${e.planTimeSeconds ?? 0}s`;
  else if (e.repScheme === "failure") target = "to failure";
  else if (e.repScheme === "range") target = `${e.repsMin}–${e.repsMax} reps`;
  else if (e.repsMin != null) target = `${e.repsMin} reps`;
  else return null;
  const weight = load(e.targetWeight, e.unit);
  return weight ? `${target} @ ${weight}` : target;
}

/** "72.5kg" | "6 bricks" | null — a weight as the app stored it. */
export const load = (weight, unit) =>
  weight == null ? null : unit === "kg" ? `${trim(weight)}kg` : `${trim(weight)} ${unit}`;

/** One line, so a note can't break the one-line-per-fact shape of the file. */
const oneLine = (text) => text.trim().replace(/\s*\n\s*/g, " ");

/** setNumber → that set's note, for the notes that say something. */
const notesByNumber = (e) =>
  new Map(
    (e.notes_ ?? [])
      .filter((n) => n.note?.trim())
      .map((n) => [n.setNumber, oneLine(n.note)]),
  );

/**
 * One line per set: the row as it is, nothing derived. The reps are always the
 * number he logged; `target hit` is the app's own flag on top of it, the one
 * the History screen draws as "OK". A set he wrote a note on carries it at
 * the end of that set's line — "incline", "it was hard" — because the note is
 * about that set, not the exercise.
 */
export function setLines(e) {
  const byNumber = new Map((e.sets_ ?? []).map((l) => [l.setNumber, l]));
  const notes = notesByNumber(e);
  const highest = Math.max(e.sets, ...[...byNumber.keys()], ...[...notes.keys()], 0);
  const lines = [];
  const withNote = (n, line) => (notes.has(n) ? `${line}${SEP}note: ${notes.get(n)}` : line);
  for (let n = 1; n <= highest; n++) {
    const l = byNumber.get(n);
    if (!l) {
      lines.push(withNote(n, `set ${n}${SEP}not logged`));
      continue;
    }
    const parts = [`set ${n}`];
    const weight = load(l.weight, e.unit);
    const effort = l.timeSeconds != null ? `${l.timeSeconds}s` : `${l.reps ?? "?"} reps`;
    parts.push(l.skipped ? "skipped" : weight ? `${weight} × ${effort}` : effort);
    if (!l.skipped && l.hitTarget) parts.push("target hit");
    if (l.loggedAt) parts.push(localTime(l.loggedAt));
    lines.push(withNote(n, parts.join(SEP)));
  }
  // A per-exercise note, from before notes were per set. Only read when the
  // database hasn't had the migration that moved those notes onto set 1.
  if (e.note) lines.push(`note: ${oneLine(e.note)}`);
  return lines;
}

const trim = (n) => String(Math.round(n * 100) / 100);

/**
 * Detail lines for what the plan asked for and didn't get.
 *
 * A set counts as not done when nothing was logged against it — whether he
 * tapped skip or simply never got there. That keeps the detail lines and
 * `sets: logged/planned` telling the same story: the lines always account for
 * exactly the gap. (The skip flag only arrived in the app this week, so for
 * anything older it is the only way to see a skip at all.)
 */
export function skipLines(exercises) {
  const lines = [];
  for (const e of exercises) {
    const missing = e.sets - e.logged;
    if (missing <= 0) continue;
    if (e.logged === 0) {
      // No set lines follow a dropped exercise, so its notes ride on this one —
      // "machine taken" is often exactly why it was dropped.
      const notes = [...notesByNumber(e)]
        .sort(([a], [b]) => a - b)
        .map(([n, note]) => `set ${n} note: ${note}`);
      lines.push(
        [`skipped exercise: ${e.name} (${e.sets} ${e.sets === 1 ? "set" : "sets"})`, ...notes].join(
          SEP,
        ),
      );
    } else {
      lines.push(`skipped sets: ${e.name} ${missing} of ${e.sets}`);
    }
  }
  return lines;
}

/**
 * What he wrote about the whole session on his way out — cardio, an extra
 * exercise, how it felt. It goes first, above the exercises, because it is
 * about the day rather than about any one of them. Newlines would break the
 * one-line-per-fact shape of the file, so they become spaces.
 */
export const noteLines = (s) =>
  s.note?.trim() ? [`note: ${s.note.trim().replace(/\s*\n\s*/g, " ")}`] : [];

/**
 * The whole block for one date: a summary line, then detail lines.
 *
 * Two sessions in a day stay one block. The summary adds `sessions: 2` and
 * totals them; each session then gets its own detail line with the same
 * fields, followed by its own skipped lines.
 */
export function blockFor(date, sessions) {
  if (!sessions.length) return null;
  const detail = [];

  if (sessions.length === 1) {
    const [s] = sessions;
    detail.push(...noteLines(s));
    detail.push(...doneLines(s.exercises));
    detail.push(...skipLines(s.exercises));
    return render(date, sessionFields(s), detail);
  }

  const total = (f) => sessions.reduce((n, s) => n + f(s), 0);
  const logged = total((s) => s.logged);
  const planned = total((s) => s.planned);
  const programs = [...new Set(sessions.map((s) => s.program))];
  const summary = [
    `sessions: ${sessions.length}`,
    `workout: ${programs.join(", ")}`,
    `day: ${sessions.map((s) => s.day).join(", ")}`,
    `at: ${localTime(sessions[0].startedAt)}`,
    `duration: ${total(activeMinutes)}min`,
    `done: ${percent(logged, planned)}%`,
    `sets: ${logged}/${planned}`,
    `reps: ${total((s) => s.reps)}`,
    `volume: ${kg(total((s) => s.volume))}`,
    ...muscleFields(sessions.flatMap((s) => s.exercises)),
  ];
  sessions.forEach((s, i) => {
    detail.push(`session ${i + 1}${SEP}${sessionFields(s).join(SEP)}`);
    detail.push(...noteLines(s));
    detail.push(...doneLines(s.exercises));
    detail.push(...skipLines(s.exercises));
  });
  return render(date, summary, detail);
}

const render = (date, fields, detail) =>
  [
    date + SEP + fields.join(SEP),
    ...detail.flatMap((d) =>
      typeof d === "string"
        ? [`  - ${d}`]
        : [`  - ${d.line}`, ...d.sub.map((line) => `    - ${line}`)],
    ),
  ].join("\n");

// ---------------------------------------------------------------- the file

const DATED = /^(\d{4}-\d{2}-\d{2}) · /;

/**
 * Every block already in the file, in order. A detail line starts with two
 * spaces and "- ", a sub-detail with four. Append-only means a date can
 * appear several times; the reader takes the last one as true, so that is the
 * one a new run compares itself against.
 */
export function parseBlocks(text) {
  const blocks = [];
  for (const line of (text ?? "").split("\n")) {
    const dated = DATED.exec(line);
    if (dated) {
      blocks.push({ date: dated[1], lines: [line] });
    } else if (blocks.length && /^ {2,}- /.test(line)) {
      blocks[blocks.length - 1].lines.push(line);
    }
  }
  return blocks.map((b) => ({ date: b.date, text: b.lines.join("\n") }));
}

export const lastBlockFor = (text, date) => {
  const mine = parseBlocks(text).filter((b) => b.date === date);
  return mine.length ? mine[mine.length - 1].text : null;
};

/** Blocks worth appending: new dates, and dates whose data has since changed. */
export function blocksToAppend(text, candidates) {
  return candidates.filter((b) => b && lastBlockFor(text, b.date) !== b.text);
}

/** Resolve the Drive folder the way TRaid's lifedata.py does. Never creates it. */
export function resolveDir(env = process.env, home = os.homedir()) {
  const explicit = (env.LIFE_DATA_DIR ?? "").trim();
  if (explicit) return { dir: explicit.replace(/^~/, home), why: null };
  const cloud = path.join(home, "Library", "CloudStorage");
  let mounts = [];
  try {
    mounts = fs
      .readdirSync(cloud)
      .filter((d) => d.startsWith("GoogleDrive-"))
      .map((d) => path.join(cloud, d, "My Drive"))
      .filter((p) => fs.existsSync(p))
      .sort();
  } catch {
    return { dir: null, why: `no ${cloud} — set LIFE_DATA_DIR` };
  }
  const existing = mounts
    .map((m) => path.join(m, FOLDER_NAME))
    .filter((p) => fs.existsSync(p));
  if (existing.length === 1) return { dir: existing[0], why: null };
  if (existing.length > 1)
    return { dir: null, why: `"${FOLDER_NAME}" in ${existing.length} Drive accounts — set LIFE_DATA_DIR` };
  return { dir: null, why: `no "${FOLDER_NAME}" folder found — set LIFE_DATA_DIR` };
}

/** Append blocks to the file, creating it with its heading if it is missing. */
export function appendBlocks(file, blocks) {
  if (!blocks.length) return 0;
  let existing = "";
  if (fs.existsSync(file)) {
    existing = fs.readFileSync(file, "utf8");
  } else {
    existing = `# ${path.basename(file, ".md")}\n\n`;
    fs.writeFileSync(file, existing, { flag: "wx" });
  }
  const lead = existing.length === 0 || existing.endsWith("\n") ? "" : "\n";
  fs.appendFileSync(file, lead + blocks.map((b) => b.text).join("\n") + "\n");
  return blocks.length;
}

// ---------------------------------------------------------------- as he finishes

/**
 * The block for each date, or nothing. The day still being lived (`openDate`)
 * shows only the sessions he has finished: one under way would otherwise be
 * written half done every time a set came in. A closed day keeps the old rule
 * and shows an unfinished session too, as `status: unfinished`, so the
 * nightly re-check and a check during the day always agree on a closed day
 * and never take turns appending.
 */
export function candidatesFor(dates, byDate, openDate) {
  return dates
    .map((date) => {
      const all = byDate.get(date) ?? [];
      const sessions = date === openDate ? all.filter((s) => s.finished) : all;
      const text = blockFor(date, sessions);
      // The finished sessions this block carries: once it is the date's last
      // block in the file, those are the ones the app may call "escrito".
      const finished = sessions.filter((s) => s.finished && s.id).map((s) => s.id);
      return text ? { date, text, finished } : null;
    })
    .filter(Boolean);
}

/**
 * Whether this tick asks the database at all, and whether it also does the
 * nightly re-check. `state` is what the last check left behind.
 */
export function due(state, now) {
  const t = now.getTime();
  const today = lifeDate(now);
  const [closed] = recentDays(now, 1);
  // After a failure, nothing is retried before `retryAt`: no connection
  // would otherwise mean a failed attempt every minute.
  const waiting = state.retryAt > t;
  const nightly =
    !waiting && state.nightlyFor !== closed && t >= dayStart(today).getTime() + NIGHTLY_AFTER_MS;
  const woke = state.tickAt != null && t - state.tickAt > SLEPT_AFTER_MS;
  const live = !waiting && (!(state.nextCheckAt > t) || woke);
  return { live, nightly, today, closed };
}

/**
 * When to ask again. `openActivity` is the last sign of life (start or last
 * set) of a session not finished yet. Recent → he is training: every tick, so
 * the block lands a minute after Finish. Old or none → every half hour.
 */
export function planNext(now, openActivity) {
  const t = now.getTime();
  const watching = openActivity != null && t - openActivity < WATCH_FOR_MS;
  return t + (watching ? WATCH_EVERY_MS : IDLE_EVERY_MS);
}

export function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    return s && typeof s === "object" ? s : {};
  } catch {
    return {};
  }
}

export function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state) + "\n");
  fs.renameSync(tmp, file);
}

export const defaultStatePath = (home = os.homedir()) =>
  path.join(home, "Library", "Application Support", "gym-bro", "lifedata.json");

/** The reason an error gives, even a refused connection (an AggregateError with no message). */
export const reasonOf = (e) =>
  String(e?.message || e?.errors?.[0]?.message || e?.code || e || "unknown error").trim();

/**
 * One `--live` check, and everything that came of it:
 *
 *   { checked: false }                      not time to look
 *   { checked: true, ok: true, appended, written, recovered, userEmail }
 *   { checked: true, ok: false, reason, failing, userEmail }
 *
 * `read(dates)` returns `{ byDate, openActivity, user, dates? }`; it is only
 * called when a check is due. It may widen the dates (a session started days
 * ago and finished today), and says so in `dates`.
 *
 * `written` lists every finished session whose day's block is now the last one
 * in the file — `appendedAt` is now when this check appended it, null when it
 * was already there. `failing` counts the failed attempts in a row and when
 * they began; `recovered` is that record on the first check that works again.
 *
 * Nothing in the folder or the state changes on a dry run, and a dry run
 * always looks. A failed read, or a folder that can't be written, leaves the
 * file alone and tries again in a few minutes.
 */
export async function liveCheck({ now = new Date(), dir, why, statePath, read, dryRun = false }) {
  const state = readState(statePath);
  const { live, nightly, today, closed } = due(state, now);
  if (!dryRun && !live && !nightly) {
    // Only the tick is noted, so a Mac that wakes up can tell it slept.
    writeState(statePath, { ...state, tickAt: now.getTime() });
    return { checked: false };
  }

  const asked = nightly ? [...recentDays(now, NIGHTLY_DAYS), today] : [closed, today];

  let data, dates, candidates, pending;
  try {
    if (!dir) throw new Error(why ?? "no Life data folder");
    data = await read(asked);
    dates = data.dates?.length ? [...new Set(data.dates)].sort() : asked;
    const file = path.join(dir, FILE_NAME);
    const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    candidates = candidatesFor(dates, data.byDate, today);
    pending = blocksToAppend(existing, candidates);
    if (!dryRun) appendBlocks(file, pending);
  } catch (e) {
    const reason = reasonOf(e);
    const failing = {
      since: state.failing?.since ?? now.getTime(),
      count: (state.failing?.count ?? 0) + 1,
      reason,
    };
    if (!dryRun) {
      writeState(statePath, {
        ...state,
        retryAt: now.getTime() + RETRY_EVERY_MS,
        // The retry is the next check, whatever the last good one planned: a
        // check made on waking can fail with the half-hour plan still ahead.
        nextCheckAt: now.getTime() + RETRY_EVERY_MS,
        failing,
        tickAt: now.getTime(),
      });
    }
    return { checked: true, ok: false, error: e, reason, failing, userEmail: state.userEmail ?? null };
  }

  const userEmail = data.user?.email ?? state.userEmail ?? null;
  if (!dryRun) {
    writeState(statePath, {
      nextCheckAt: planNext(now, data.openActivity),
      nightlyFor: nightly ? closed : state.nightlyFor,
      tickAt: now.getTime(),
      ...(userEmail ? { userEmail } : {}),
      // Whether the app could be told is the caller's business; keep it.
      ...(state.reportFailing ? { reportFailing: state.reportFailing } : {}),
    });
  }
  const appendedDates = new Set(pending.map((b) => b.date));
  const written = candidates.flatMap((c) =>
    c.finished.map((sessionId) => ({
      sessionId,
      appendedAt: appendedDates.has(c.date) ? now.toISOString() : null,
    })),
  );
  return {
    checked: true,
    ok: true,
    appended: pending,
    written,
    recovered: state.failing ?? null,
    userEmail,
  };
}

/**
 * One `--live` tick, as a list: what it appended (an empty list when there was
 * nothing new) or `null` when it was not time to look. A failure is thrown, for
 * the caller to log. `liveCheck` has the whole story.
 */
export async function runLive(opts) {
  const result = await liveCheck(opts);
  if (!result.checked) return null;
  if (!result.ok) throw result.error;
  return result.appended;
}

// ---------------------------------------------------------------- telling the app

/**
 * What the app is told after a check: when, whether it worked (and if not,
 * why), whose data it is, and which finished sessions are in the file.
 */
export function statusPayload(result, now) {
  return {
    at: now.toISOString(),
    ok: result.ok,
    error: result.ok ? null : result.reason,
    userEmail: result.userEmail ?? null,
    written: result.ok ? result.written : [],
  };
}

/** POST the payload to the app. Throws with the app's answer when it isn't a yes. */
export async function reportStatus({ url, token, payload, fetchImpl = fetch, timeoutMs = 10_000 }) {
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 160).trim();
    throw new Error(`the app answered ${res.status}${body ? ` ${body}` : ""}`);
  }
}

// ---------------------------------------------------------------- the log

const stampOf = (ms) => localDateTime(new Date(ms));

/** One line per failed attempt: when, which attempt, why, and when it tries again. */
export function failureLine(failing, now, retryAt) {
  const which =
    failing.count > 1
      ? `attempt ${failing.count} failing since ${localTime(new Date(failing.since))}`
      : "attempt failed";
  return `[lifedata] ${stampOf(now.getTime())} live: FAILED (${which}): ${failing.reason} — nothing written, next try ${localTime(new Date(retryAt))}`;
}

/** One line when a check works again after failing. */
export function recoveryLine(failing, now) {
  const n = failing.count;
  return `[lifedata] ${stampOf(now.getTime())} live: recovered after ${n} failed attempt${n === 1 ? "" : "s"} since ${localTime(new Date(failing.since))} (last: ${failing.reason})`;
}

// ---------------------------------------------------------------- the data

/** A setting from the environment, or else from `.env.lifedata` in the repo. */
function loadEnv(name, env = process.env) {
  if (env[name]) return env[name];
  const file = path.join(REPO, ".env.lifedata");
  if (!fs.existsSync(file)) return null;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = new RegExp(`^\\s*${name}\\s*=\\s*(.*)$`).exec(line);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "") || null;
  }
  return null;
}

const loadUrl = (env = process.env) => loadEnv("LIFEDATA_DATABASE_URL", env);

/**
 * Read the sessions of the given life days, grouped by date.
 *
 * Only Martin's rows. One user in the database is him; if a second ever
 * appears (a real Google sign-in next to the dev login) this stops and says
 * so rather than quietly logging someone else's workouts.
 */
async function readDays(sql, asked, { finishedSince = null } = {}) {
  return sql.begin("read only", async (sql) => {
    const users = await sql`select id, email from users order by email`;
    if (users.length === 0) throw new Error("no users in the database");
    let user = users[0];
    if (users.length > 1) {
      const wanted = (process.env.LIFEDATA_USER_EMAIL ?? "").trim();
      user = users.find((u) => u.email === wanted);
      if (!user)
        throw new Error(
          `${users.length} users — set LIFEDATA_USER_EMAIL to one of: ${users.map((u) => u.email).join(", ")}`,
        );
    }

    // A session finished lately whose day is not among the asked ones — left
    // open on the 12th, finished on the 14th — has its day checked too, so it
    // is rewritten as soon as it is finished.
    let dates = asked;
    if (finishedSince) {
      const late = await sql`
        select s.started_at from sessions s
         where s.user_id = ${user.id} and s.finished_at >= ${finishedSince}`;
      dates = [...new Set([...asked, ...late.map((r) => lifeDate(r.started_at))])].sort();
    }
    const from = dayStart(dates[0]);
    const to = new Date(dayStart(dates[dates.length - 1]).getTime() + 86_400_000);

    const rows = await sql`
      select s.id, s.started_at, s.finished_at, s.paused_ms, s.note,
             p.name as program, d.name as day,
             (select max(l.created_at) from set_logs l where l.session_id = s.id) as last_log_at,
             (select count(*)::int from set_logs l
               where l.session_id = s.id and l.skipped = false) as logged,
             (select coalesce(sum(e.sets), 0)::int from exercises e
               where e.variation_id = s.variation_id) as planned,
             (select coalesce(sum(l.reps), 0)::int from set_logs l
               where l.session_id = s.id and l.skipped = false) as reps,
             -- Kilos only. A machine measured in bricks has no honest kilo
             -- figure, and the app's own History screen leaves it out the
             -- same way, so the two numbers agree.
             (select coalesce(sum(l.weight_kg * l.reps), 0)::float
                from set_logs l
                join exercises ex on ex.id = l.exercise_id
               where l.session_id = s.id and l.skipped = false
                 and ex.weight_unit = 'kg') as volume
        from sessions s
        join days d on d.id = s.day_id
        join programs p on p.id = d.program_id
       where s.user_id = ${user.id}
         and s.started_at >= ${from}
         and s.started_at < ${to}
       order by s.started_at`;
    if (!rows.length) return { user, byDate: new Map(), openActivity: null, dates };

    // The last sign of life of a session not finished yet — its start or its
    // latest set — so `--live` knows he is training and keeps watching.
    let openActivity = null;
    for (const r of rows) {
      if (r.finished_at != null) continue;
      const seen = Math.max(r.started_at.getTime(), r.last_log_at?.getTime() ?? 0);
      openActivity = Math.max(openActivity ?? 0, seen);
    }

    // This runs against production on its own schedule, which can be ahead of
    // the migration that added per-set notes. Ask rather than fail.
    const [{ has_set_notes: hasSetNotes }] =
      await sql`select to_regclass('public.set_notes') is not null as has_set_notes`;

    const perExercise = await sql`
      select s.id as session_id, e.id as exercise_id, e.name, e.sets, e.weight_unit,
             e.section_name, e.measurement, e.rep_scheme, e.reps_min, e.reps_max,
             e.time_seconds as plan_time_seconds, e.target_weight,
             ${
               hasSetNotes
                 ? sql`null::text`
                 : sql`(select n.note from session_notes n
                         where n.session_id = s.id and n.exercise_id = e.id)`
             } as note,
             count(l.id)::int as logged,
             coalesce(sum(l.reps), 0)::int as reps,
             coalesce(sum(case when e.weight_unit = 'kg'
                                then l.weight_kg * l.reps end), 0)::float as volume,
             max(l.weight_kg)::float as max_weight
        from sessions s
        join exercises e on e.variation_id = s.variation_id
        left join set_logs l
          on l.session_id = s.id and l.exercise_id = e.id and l.skipped = false
       where s.id in ${sql(rows.map((r) => r.id))}
       group by s.id, e.id, e.name, e.sets, e.weight_unit, e.section_name,
                e.measurement, e.rep_scheme, e.reps_min, e.reps_max,
                e.time_seconds, e.target_weight, e.position
       order by s.id, e.position`;

    // Every row, so the block can show the sets themselves and not just totals.
    const perSet = await sql`
      select l.session_id, l.exercise_id, l.set_number, l.weight_kg, l.reps,
             l.time_seconds, l.hit_target, l.skipped, l.created_at
        from set_logs l
       where l.session_id in ${sql(rows.map((r) => r.id))}
       order by l.session_id, l.exercise_id, l.set_number`;

    // Per-set notes. Empty on a database from before they existed, whose
    // per-exercise notes are read above instead.
    const perSetNote = hasSetNotes
      ? await sql`
          select n.session_id, n.exercise_id, n.set_number, n.note
            from set_notes n
           where n.session_id in ${sql(rows.map((r) => r.id))}
           order by n.session_id, n.exercise_id, n.set_number`
      : [];

    const byDate = new Map();
    for (const r of rows) {
      const finished = r.finished_at != null;
      const { endedAt, leftOpen } = activeEnd({
        startedAt: r.started_at,
        times: perSet.filter((l) => l.session_id === r.id).map((l) => l.created_at),
        finishedAt: r.finished_at,
        pausedMs: r.paused_ms,
      });
      // Started and abandoned without logging anything is not a training day.
      if (!endedAt || (!finished && r.logged === 0)) continue;
      const date = lifeDate(r.started_at);
      const session = {
        id: r.id,
        program: r.program,
        day: r.day,
        startedAt: r.started_at,
        endedAt,
        finishedAt: r.finished_at,
        leftOpen,
        pausedMs: r.paused_ms,
        finished,
        logged: r.logged,
        planned: r.planned,
        reps: r.reps,
        volume: r.volume,
        note: r.note,
        exercises: perExercise
          .filter((e) => e.session_id === r.id)
          .map((e) => ({
            name: e.name,
            section: e.section_name,
            sets: e.sets,
            logged: e.logged,
            reps: e.reps,
            volume: e.volume,
            unit: e.weight_unit,
            maxWeight: e.max_weight,
            measurement: e.measurement,
            repScheme: e.rep_scheme,
            repsMin: e.reps_min,
            repsMax: e.reps_max,
            planTimeSeconds: e.plan_time_seconds,
            targetWeight: e.target_weight,
            note: e.note,
            sets_: perSet
              .filter((l) => l.session_id === r.id && l.exercise_id === e.exercise_id)
              .map((l) => ({
                setNumber: l.set_number,
                weight: l.weight_kg,
                reps: l.reps,
                timeSeconds: l.time_seconds,
                hitTarget: l.hit_target,
                skipped: l.skipped,
                loggedAt: l.created_at,
              })),
            notes_: perSetNote
              .filter((n) => n.session_id === r.id && n.exercise_id === e.exercise_id)
              .map((n) => ({ setNumber: n.set_number, note: n.note })),
          })),
      };
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push(session);
    }
    return { user, byDate, openActivity, dates };
  });
}

// ---------------------------------------------------------------- the job

async function main(argv) {
  const dryRun = argv.includes("--dry-run");
  const daysArg = argv.indexOf("--days");
  const days = daysArg >= 0 ? Number(argv[daysArg + 1]) : 8;
  if (!Number.isInteger(days) || days < 1 || days > 400) {
    console.error(`[lifedata] --days must be a whole number of days, got ${argv[daysArg + 1]}`);
    return 1;
  }

  const { dir, why } = resolveDir();
  if (argv.includes("--where")) {
    console.log(dir ?? `(unresolved) ${why}`);
    return dir ? 0 : 1;
  }
  if (argv.includes("--live")) return live({ dir, why, dryRun });
  if (!dir) {
    console.error(`[lifedata] ${why} — nothing written`);
    return 1;
  }

  const url = loadUrl();
  if (!url) {
    console.error("[lifedata] no LIFEDATA_DATABASE_URL (env or .env.lifedata) — nothing written");
    return 1;
  }

  const dates = recentDays(new Date(), days);
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 1, prepare: false, idle_timeout: 5, connect_timeout: 20 });
  let data;
  try {
    data = await readDays(sql, dates);
  } finally {
    await sql.end({ timeout: 5 });
  }

  const candidates = dates
    .map((d) => {
      const block = blockFor(d, data.byDate.get(d) ?? []);
      return block ? { date: d, text: block } : null;
    })
    .filter(Boolean);

  const file = path.join(dir, FILE_NAME);
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const pending = blocksToAppend(existing, candidates);

  const span = `${dates[0]}..${dates[dates.length - 1]}`;
  if (!pending.length) {
    console.log(`[lifedata] ${span}: ${candidates.length} day(s) with data, all already logged`);
    return 0;
  }
  if (dryRun) {
    console.log(`[lifedata] ${span}: would append ${pending.length} block(s) to ${file}`);
    for (const b of pending) console.log(b.text);
    return 0;
  }
  appendBlocks(file, pending);
  console.log(`[lifedata] ${span}: appended ${pending.length} block(s) to ${file}`);
  for (const b of pending) console.log(b.text);
  return 0;
}

/**
 * `--live`, as launchd runs it every minute. Silent when it is not time to
 * look or there is nothing new, so the log only holds what was written, what
 * went wrong (one dated line per failed attempt) and when it works again.
 */
async function live({ dir, why, dryRun }) {
  const statePath = (process.env.LIFEDATA_STATE ?? "").trim() || defaultStatePath();
  const read = async (dates) => {
    const url = loadUrl();
    if (!url) throw new Error("no LIFEDATA_DATABASE_URL (env or .env.lifedata)");
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, { max: 1, prepare: false, idle_timeout: 5, connect_timeout: 20 });
    try {
      return await readDays(sql, dates, {
        finishedSince: new Date(Date.now() - RECENTLY_FINISHED_MS),
      });
    } finally {
      await sql.end({ timeout: 5 }).catch(() => {});
    }
  };

  const now = new Date();
  const result = await liveCheck({ now, dir, why, statePath, read, dryRun });
  if (!result.checked) return 0;

  if (dryRun) {
    if (!result.ok) {
      console.error(`[lifedata] live: ${result.reason} — would write nothing`);
      return 1;
    }
    console.log(`[lifedata] live: would append ${result.appended.length} block(s) to ${path.join(dir, FILE_NAME)}`);
    for (const b of result.appended) console.log(b.text);
    return 0;
  }

  // Tell the app, so the phone shows what happened. Not configured means the
  // status line is simply not switched on; that is not a failure.
  const statusUrl = loadEnv("LIFEDATA_STATUS_URL");
  const statusToken = loadEnv("LIFEDATA_STATUS_TOKEN");
  let toldError = null;
  if (statusUrl && statusToken) {
    try {
      await reportStatus({ url: statusUrl, token: statusToken, payload: statusPayload(result, now) });
    } catch (e) {
      toldError = reasonOf(e);
    }
  }

  if (!result.ok) {
    const { retryAt } = readState(statePath);
    const line = failureLine(result.failing, now, retryAt ?? now.getTime() + RETRY_EVERY_MS);
    console.error(toldError ? `${line} · the app wasn't told either: ${toldError}` : line);
    return 1;
  }

  if (result.recovered) console.log(recoveryLine(result.recovered, now));
  if (result.appended.length) {
    console.log(
      `[lifedata] ${localDateTime(now)} live: appended ${result.appended.length} block(s) to ${path.join(dir, FILE_NAME)}`,
    );
    for (const b of result.appended) console.log(b.text.split("\n")[0]);
  }

  // The file is fine but the app could not be told. Said once when it starts
  // and again when it changes, not every minute; and once when it is over.
  const state = readState(statePath);
  const was = state.reportFailing;
  if (toldError) {
    if (!was || was.reason !== toldError) {
      console.error(
        `[lifedata] ${localDateTime(now)} live: written, but the app could not be told: ${toldError} — the phone shows "esperando a la Mac" until it can`,
      );
    }
    writeState(statePath, {
      ...state,
      reportFailing: { since: was?.since ?? now.getTime(), count: (was?.count ?? 0) + 1, reason: toldError },
    });
  } else if (was && statusUrl && statusToken) {
    console.log(
      `[lifedata] ${localDateTime(now)} live: the app is told again, after ${was.count} failed report${was.count === 1 ? "" : "s"} since ${localTime(new Date(was.since))}`,
    );
    delete state.reportFailing;
    writeState(statePath, state);
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((e) => {
      // Never raise: a bad night for Drive or Neon logs a reason and stops there.
      console.error(`[lifedata] ${e?.name ?? "Error"}: ${e?.message ?? e}`);
      process.exit(1);
    });
}
