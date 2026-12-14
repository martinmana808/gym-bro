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
/** The nightly re-check waits until 04:05, like the job it replaces. */
export const NIGHTLY_AFTER_MS = 5 * 60_000;
/** Closed days the nightly re-check covers: yesterday and the 7 before it. */
export const NIGHTLY_DAYS = 8;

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
    `duration: ${minutesOf(s.endedAt.getTime() - s.startedAt.getTime() - s.pausedMs)}min`,
    `done: ${percent(s.logged, s.planned)}%`,
    `sets: ${s.logged}/${s.planned}`,
    `reps: ${s.reps}`,
    `volume: ${kg(s.volume)}`,
    ...muscleFields(s.exercises),
  ];
  // Added after the fields he already had, so nothing above shifts.
  if (s.finished) fields.push(`ended: ${localTime(s.endedAt)}`);
  if (!s.finished) fields.push("status: unfinished");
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
    `duration: ${total((s) =>
      minutesOf(s.endedAt.getTime() - s.startedAt.getTime() - s.pausedMs),
    )}min`,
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
      return text ? { date, text } : null;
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
  const live = !waiting && !(state.nextCheckAt > t);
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

/**
 * One `--live` tick. `read(dates)` returns `{ byDate, openActivity }`; it is
 * only called when a check is due. Returns what it appended (an empty list
 * when there was nothing new) or `null` when it was not time to look.
 *
 * Nothing in the folder or the state changes on a dry run, and a dry run
 * always looks. A failed read leaves the file alone and tries again in a few
 * minutes; the error goes up to the caller to be logged.
 */
export async function runLive({ now = new Date(), dir, why, statePath, read, dryRun = false }) {
  const state = readState(statePath);
  const { live, nightly, today, closed } = due(state, now);
  if (!dryRun && !live && !nightly) return null;

  const dates = nightly
    ? [...recentDays(now, NIGHTLY_DAYS), today]
    : [closed, today];

  let data;
  try {
    if (!dir) throw new Error(why ?? "no Life data folder");
    data = await read(dates);
  } catch (e) {
    if (!dryRun) {
      writeState(statePath, { ...state, retryAt: now.getTime() + RETRY_EVERY_MS });
    }
    throw e;
  }

  const file = path.join(dir, FILE_NAME);
  const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const pending = blocksToAppend(existing, candidatesFor(dates, data.byDate, today));
  if (dryRun) return pending;

  appendBlocks(file, pending);
  writeState(statePath, {
    nextCheckAt: planNext(now, data.openActivity),
    nightlyFor: nightly ? closed : state.nightlyFor,
  });
  return pending;
}

// ---------------------------------------------------------------- the data

function loadUrl(env = process.env) {
  if (env.LIFEDATA_DATABASE_URL) return env.LIFEDATA_DATABASE_URL;
  const file = path.join(REPO, ".env.lifedata");
  if (!fs.existsSync(file)) return null;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*LIFEDATA_DATABASE_URL\s*=\s*(.*)$/.exec(line);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  }
  return null;
}

/**
 * Read the sessions of the given life days, grouped by date.
 *
 * Only Martin's rows. One user in the database is him; if a second ever
 * appears (a real Google sign-in next to the dev login) this stops and says
 * so rather than quietly logging someone else's workouts.
 */
async function readDays(sql, dates) {
  const from = dayStart(dates[0]);
  const to = new Date(dayStart(dates[dates.length - 1]).getTime() + 86_400_000);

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
    if (!rows.length) return { user, byDate: new Map(), openActivity: null };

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
      const endedAt = r.finished_at ?? r.last_log_at;
      // Started and abandoned without logging anything is not a training day.
      if (!endedAt || (!finished && r.logged === 0)) continue;
      const date = lifeDate(r.started_at);
      const session = {
        id: r.id,
        program: r.program,
        day: r.day,
        startedAt: r.started_at,
        endedAt,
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
    return { user, byDate, openActivity };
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
 * look or there is nothing new, so the log only holds what was written and
 * what went wrong.
 */
async function live({ dir, why, dryRun }) {
  const stamp = () => {
    const p = parts(new Date());
    return `${p.year}-${p.month}-${p.day} ${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
  };
  const statePath = (process.env.LIFEDATA_STATE ?? "").trim() || defaultStatePath();
  const read = async (dates) => {
    const url = loadUrl();
    if (!url) throw new Error("no LIFEDATA_DATABASE_URL (env or .env.lifedata)");
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, { max: 1, prepare: false, idle_timeout: 5, connect_timeout: 20 });
    try {
      return await readDays(sql, dates);
    } finally {
      await sql.end({ timeout: 5 });
    }
  };

  let appended;
  try {
    appended = await runLive({ dir, why, statePath, read, dryRun });
  } catch (e) {
    // A refused connection is an AggregateError with no message of its own.
    const reason = e?.message || e?.errors?.[0]?.message || e?.code || String(e);
    console.error(`[lifedata] ${stamp()} live: ${reason} — nothing written, trying again in a few minutes`);
    return 1;
  }
  if (dryRun) {
    console.log(`[lifedata] live: would append ${appended.length} block(s) to ${path.join(dir, FILE_NAME)}`);
    for (const b of appended) console.log(b.text);
    return 0;
  }
  if (appended?.length) {
    console.log(`[lifedata] ${stamp()} live: appended ${appended.length} block(s) to ${path.join(dir, FILE_NAME)}`);
    for (const b of appended) console.log(b.text.split("\n")[0]);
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
