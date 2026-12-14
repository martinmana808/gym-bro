import {
  boolean,
  integer,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { WeightUnit } from "@/lib/workout";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name"),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const programs = pgTable("programs", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const days = pgTable("days", {
  id: uuid("id").primaryKey().defaultRandom(),
  programId: uuid("program_id")
    .notNull()
    .references(() => programs.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  defaultRestSeconds: integer("default_rest_seconds").notNull().default(90),
});

export const variations = pgTable("variations", {
  id: uuid("id").primaryKey().defaultRandom(),
  dayId: uuid("day_id")
    .notNull()
    .references(() => days.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Measurement = "reps" | "time";
export type RepScheme = "fixed" | "range" | "failure";

export const exercises = pgTable("exercises", {
  id: uuid("id").primaryKey().defaultRandom(),
  variationId: uuid("variation_id")
    .notNull()
    .references(() => variations.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  lineageId: uuid("lineage_id").notNull(),
  sectionName: text("section_name"),
  supersetKey: text("superset_key"),
  name: text("name").notNull(),
  sets: integer("sets").notNull(),
  measurement: text("measurement").$type<Measurement>().notNull(),
  repScheme: text("rep_scheme").$type<RepScheme>(),
  repsMin: integer("reps_min"),
  repsMax: integer("reps_max"),
  timeSeconds: integer("time_seconds"),
  restOverrideSeconds: integer("rest_override_seconds"),
  note: text("note"),
  weightUnit: text("weight_unit").$type<WeightUnit>().notNull().default("kg"),
  targetWeight: real("target_weight"),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  dayId: uuid("day_id")
    .notNull()
    .references(() => days.id, { onDelete: "cascade" }),
  variationId: uuid("variation_id")
    .notNull()
    .references(() => variations.id, { onDelete: "cascade" }),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  // When the current rest ends. Server-side so the countdown survives leaving
  // the page, reloading, or closing the app — and so the active-session bar
  // can show it from anywhere. Null when not resting.
  restEndsAt: timestamp("rest_ends_at", { withTimezone: true }),
  // Pause: `pausedAt` is set while paused, `pausedMs` accumulates time already
  // spent paused. Elapsed = now - startedAt - pausedMs - (now - pausedAt).
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  pausedMs: integer("paused_ms").notNull().default(0),
  // One free-text note about the whole session, not about any one exercise:
  // "20min cardio after", "two extra chest exercises". Asked for on the finish
  // screen and editable afterwards from History.
  note: text("note"),
});

export const setLogs = pgTable(
  "set_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    setNumber: integer("set_number").notNull(),
    // Column keeps its historical name; the number is in the exercise's weightUnit.
    weight: real("weight_kg"),
    reps: integer("reps"),
    timeSeconds: integer("time_seconds"),
    hitTarget: boolean("hit_target").notNull().default(false),
    // A deliberate "not doing this one today". The row exists so the app can
    // tell "decided against it" from "haven't got there yet" — without it a
    // skip is invisible to everything that reads progress out of this table,
    // and the session walks you back to the exercise you just refused.
    // Values stay null: a skipped set is zero work, and counts as such.
    skipped: boolean("skipped").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("set_logs_unique_set").on(t.sessionId, t.exerciseId, t.setNumber)],
);

// LEGACY: one note per exercise per session. Superseded by `set_notes`; the
// 0008 migration copied every row onto set 1 of the same exercise. Nothing
// writes here any more, and the table is kept only so no note can be lost.
export const sessionNotes = pgTable(
  "session_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    note: text("note").notNull(),
  },
  (t) => [uniqueIndex("session_notes_unique").on(t.sessionId, t.exerciseId)],
);

// One optional one-line note per set, for this session only: "incline" (the
// flat bench was taken), "it was hard". Its own table rather than a column on
// set_logs, so a note can be written before the set is logged and survives a
// skip being undone (which deletes the skipped row). It never seeds the next
// session — a note is about that day's set, not about the exercise.
export const setNotes = pgTable(
  "set_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    exerciseId: uuid("exercise_id")
      .notNull()
      .references(() => exercises.id, { onDelete: "cascade" }),
    setNumber: integer("set_number").notNull(),
    note: text("note").notNull(),
  },
  (t) => [uniqueIndex("set_notes_unique_set").on(t.sessionId, t.exerciseId, t.setNumber)],
);

// Life data: what the Mac job (scripts/lifedata.mjs --live) did with each
// finished session. The Mac writes the day's block to Gym-bro.md in Drive and
// then tells the app (POST /api/lifedata/status) which finished sessions are in
// the file; one row each, so the session and History can say "Life data:
// escrito 21:56". `writtenAt` is when the block with it was appended — or,
// for one that was already there, when the Mac first confirmed it.
export const lifedataWrites = pgTable("lifedata_writes", {
  sessionId: uuid("session_id")
    .primaryKey()
    .references(() => sessions.id, { onDelete: "cascade" }),
  writtenAt: timestamp("written_at", { withTimezone: true }).notNull(),
});

// The one Mac that writes Life data, as it last reported in (a single row,
// id "mac"). `lastError` is set while its latest check failed — no database,
// no Drive — and cleared by the next one that works, so the app can tell
// "esperando a la Mac" (it hasn't checked since the finish) from "no se pudo
// escribir" (it checked and failed). `userEmail` is whose sessions it writes;
// nobody else is shown a Life data line. `firstSeenAt` is when the line was
// switched on: sessions from long before it never get one.
export const lifedataMac = pgTable("lifedata_mac", {
  id: text("id").primaryKey(),
  userEmail: text("user_email"),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }).notNull(),
  lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
  lastError: text("last_error"),
  lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
});

// One row per installed device that opted into push. `endpoint` is the push
// service URL the browser handed us; it is the natural key (a device that
// re-subscribes gets a new one, and stale ones are deleted on 404/410).
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// The one pending "rest is over" push per user. iOS can't schedule a local
// notification, so the server holds the timer: a request sleeps until `fireAt`
// and only pushes if `token` still matches (skip/extend/next set replace it).
export const restAlerts = pgTable("rest_alerts", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  token: uuid("token").notNull(),
  fireAt: timestamp("fire_at", { withTimezone: true }).notNull(),
  sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "cascade" }),
  body: text("body"),
});

export type Program = typeof programs.$inferSelect;
export type Day = typeof days.$inferSelect;
export type Variation = typeof variations.$inferSelect;
export type Exercise = typeof exercises.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type SetLog = typeof setLogs.$inferSelect;
export type SessionNote = typeof sessionNotes.$inferSelect;
export type SetNote = typeof setNotes.$inferSelect;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type RestAlert = typeof restAlerts.$inferSelect;
export type LifedataWrite = typeof lifedataWrites.$inferSelect;
export type LifedataMac = typeof lifedataMac.$inferSelect;

// Compat shapes the query layer synthesizes so the existing UI is unchanged.
// A "workout" in the UI is a Day + its Base variation; a "block" is a run of
// exercises sharing a superset_key.
export type Workout = {
  id: string; // = day.id
  programId: string;
  userId: string;
  name: string;
  defaultRestSeconds: number;
  createdAt: Date;
};
export type Block = { id: string; position: number };
