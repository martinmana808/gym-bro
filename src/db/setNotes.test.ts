/**
 * Per-set notes against a real Postgres (PGlite, in memory, migrated with the
 * app's own migrations): the write path the runner and the outbox both use,
 * the read the next session starts from, and the migration that moved the old
 * per-exercise notes across.
 */
import fs from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import { enqueue, parseQueue, serializeQueue, type OutboxEntry, type OutboxOp } from "@/lib/outbox";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

// Hand getDb() an in-memory database before anything asks for one.
const client = new PGlite();
const db = drizzle(client, { schema });
(globalThis as { __gymDb?: unknown }).__gymDb = migrate(db, { migrationsFolder: "./drizzle" }).then(
  () => db,
);

const { applyOp, writeFinish, writeSet, writeSetNote } = await import("./sessionWrites");
const { getSessionData } = await import("./queries");

let userId = "";
let variationId = "";
let dayId = "";
let exerciseId = "";

async function startSession(startedAt: Date) {
  const [s] = await db
    .insert(schema.sessions)
    .values({ dayId, variationId, userId, startedAt })
    .returning();
  return s;
}

const notesOf = async (sessionId: string) =>
  (await getSessionData(sessionId, userId))!.notes
    .map((n) => [n.setNumber, n.note] as const)
    .sort(([a], [b]) => a - b);

beforeAll(async () => {
  await (globalThis as { __gymDb?: Promise<unknown> }).__gymDb;
  const [u] = await db.insert(schema.users).values({ email: "tino@example.test" }).returning();
  userId = u.id;
  const [p] = await db.insert(schema.programs).values({ userId, name: "Push" }).returning();
  const [d] = await db
    .insert(schema.days)
    .values({ programId: p.id, position: 0, name: "Day 1" })
    .returning();
  dayId = d.id;
  const [v] = await db
    .insert(schema.variations)
    .values({ dayId, position: 0, name: "Week 1" })
    .returning();
  variationId = v.id;
  const [e] = await db
    .insert(schema.exercises)
    .values({
      variationId,
      position: 0,
      lineageId: crypto.randomUUID(),
      name: "Press plano",
      sets: 3,
      measurement: "reps",
      repScheme: "fixed",
      repsMin: 10,
    })
    .returning();
  exerciseId = e.id;
});

beforeEach(async () => {
  await db.delete(schema.sessions);
});

const logged = (setNumber: number, reps = 10) => ({
  exerciseId,
  setNumber,
  weight: 40,
  reps,
  timeSeconds: null,
});

describe("per-set notes in the database", () => {
  it("saves a note per set: 'incline' on 1, nothing on 2, 'it was hard' on 3", async () => {
    const s = await startSession(new Date("2026-12-01T20:00:00Z"));
    await writeSet(s.id, logged(1));
    await writeSetNote(s.id, exerciseId, 1, "incline");
    await writeSet(s.id, logged(2));
    await writeSet(s.id, logged(3, 8));
    await writeSetNote(s.id, exerciseId, 3, "it was hard");

    expect(await notesOf(s.id)).toEqual([
      [1, "incline"],
      [3, "it was hard"],
    ]);
  });

  it("overwrites a set's note rather than adding a second one", async () => {
    const s = await startSession(new Date("2026-12-01T20:00:00Z"));
    await writeSetNote(s.id, exerciseId, 1, "flat");
    await writeSetNote(s.id, exerciseId, 1, "incline");
    expect(await notesOf(s.id)).toEqual([[1, "incline"]]);
  });

  it("treats an empty note as no note: nothing stored, and clearing one removes it", async () => {
    const s = await startSession(new Date("2026-12-01T20:00:00Z"));
    await writeSetNote(s.id, exerciseId, 2, "");
    await writeSetNote(s.id, exerciseId, 2, "   ");
    expect(await notesOf(s.id)).toEqual([]);

    await writeSetNote(s.id, exerciseId, 1, "incline");
    await writeSetNote(s.id, exerciseId, 1, "");
    expect(await notesOf(s.id)).toEqual([]);
    expect(await db.select().from(schema.setNotes)).toHaveLength(0);
  });

  it("keeps a note written before the set is logged, and through a skip being undone", async () => {
    const s = await startSession(new Date("2026-12-01T20:00:00Z"));
    await writeSetNote(s.id, exerciseId, 1, "incline");
    await applyOp({ kind: "skip", sessionId: s.id, sets: [{ exerciseId, setNumber: 1 }] }, userId);
    await applyOp({ kind: "unskip", sessionId: s.id }, userId);
    await writeSet(s.id, logged(1));
    expect(await notesOf(s.id)).toEqual([[1, "incline"]]);
  });

  it("starts the next session clean: last time's numbers carry over, its notes don't", async () => {
    const first = await startSession(new Date("2026-12-01T20:00:00Z"));
    await writeSet(first.id, logged(1));
    await writeSetNote(first.id, exerciseId, 1, "incline");
    await writeSetNote(first.id, exerciseId, 3, "it was hard");
    await writeFinish(first, new Date("2026-12-01T21:00:00Z").getTime());

    const next = await startSession(new Date("2026-12-08T20:00:00Z"));
    const data = await getSessionData(next.id, userId);
    expect(data!.notes).toEqual([]);
    expect(data!.previousLogs.map((l) => l.setNumber)).toEqual([1]);
    // And the first session still has its own.
    expect(await notesOf(first.id)).toEqual([
      [1, "incline"],
      [3, "it was hard"],
    ]);
  });
});

describe("offline sync of per-set notes", () => {
  /** What the phone does with no signal: queue, persist, reload. */
  const offlineQueue = (ops: OutboxOp[]) => {
    let q: OutboxEntry[] = [];
    ops.forEach((op, i) => (q = enqueue(q, op, { id: `e${i}`, now: i })));
    return parseQueue(serializeQueue(q));
  };

  /** What POST /api/outbox does with it once there is signal. */
  const upload = async (q: OutboxEntry[]) => {
    for (const e of q) await applyOp(e.op, userId);
  };

  it("uploads notes written with no signal onto the right sets", async () => {
    const s = await startSession(new Date("2026-12-01T20:00:00Z"));
    const q = offlineQueue([
      { kind: "log", sessionId: s.id, ...logged(1), hitTarget: true },
      { kind: "note", sessionId: s.id, exerciseId, setNumber: 1, note: "incline" },
      { kind: "log", sessionId: s.id, ...logged(2), hitTarget: true },
      { kind: "log", sessionId: s.id, ...logged(3, 8), hitTarget: false },
      { kind: "note", sessionId: s.id, exerciseId, setNumber: 3, note: "hard" },
      { kind: "note", sessionId: s.id, exerciseId, setNumber: 3, note: "it was hard" },
    ]);
    // The two edits of set 3's note collapsed into the last one while queued.
    expect(q.filter((e) => e.op.kind === "note")).toHaveLength(2);
    await upload(q);
    expect(await notesOf(s.id)).toEqual([
      [1, "incline"],
      [3, "it was hard"],
    ]);
    const logs = await db.select().from(schema.setLogs).where(eq(schema.setLogs.sessionId, s.id));
    expect(logs).toHaveLength(3);
  });

  it("lands the same state when a batch is replayed after a lost answer", async () => {
    const s = await startSession(new Date("2026-12-01T20:00:00Z"));
    const q = offlineQueue([
      { kind: "note", sessionId: s.id, exerciseId, setNumber: 1, note: "incline" },
      { kind: "note", sessionId: s.id, exerciseId, setNumber: 2, note: "" },
    ]);
    await upload(q);
    await upload(q);
    expect(await notesOf(s.id)).toEqual([[1, "incline"]]);
  });

  it("puts a per-exercise note queued by an older build on set 1", async () => {
    const s = await startSession(new Date("2026-12-01T20:00:00Z"));
    const q = parseQueue(
      JSON.stringify([
        {
          id: "old",
          queuedAt: 0,
          attempts: 0,
          op: { kind: "note", sessionId: s.id, exerciseId, note: "Smith" },
        },
      ]),
    );
    await upload(q);
    expect(await notesOf(s.id)).toEqual([[1, "Smith"]]);
  });
});

describe("the migration to per-set notes", () => {
  it("moves every per-exercise note onto set 1 and leaves the old table intact", async () => {
    const pg = new PGlite();
    const dir = path.resolve("drizzle");
    const journal = JSON.parse(fs.readFileSync(path.join(dir, "meta/_journal.json"), "utf8")) as {
      entries: { tag: string }[];
    };
    const run = async (tag: string) => {
      const sql = fs.readFileSync(path.join(dir, `${tag}.sql`), "utf8");
      for (const stmt of sql.split("--> statement-breakpoint")) {
        if (stmt.trim()) await pg.exec(stmt);
      }
    };
    const tags = journal.entries.map((e) => e.tag);
    const at = tags.indexOf("0008_per_set_notes");
    expect(at).toBeGreaterThan(0);
    for (const tag of tags.slice(0, at)) await run(tag);

    // A database as it stands today: two sessions with per-exercise notes.
    const [{ id: u }] = (
      await pg.query<{ id: string }>(`insert into users (email) values ('a@b.c') returning id`)
    ).rows;
    const [{ id: p }] = (
      await pg.query<{ id: string }>(
        `insert into programs (user_id, name) values ($1, 'P') returning id`,
        [u],
      )
    ).rows;
    const [{ id: d }] = (
      await pg.query<{ id: string }>(
        `insert into days (program_id, position, name) values ($1, 0, 'D') returning id`,
        [p],
      )
    ).rows;
    const [{ id: v }] = (
      await pg.query<{ id: string }>(
        `insert into variations (day_id, position, name) values ($1, 0, 'W1') returning id`,
        [d],
      )
    ).rows;
    const exIds: string[] = [];
    for (const name of ["Sentadillas", "Remo"]) {
      exIds.push(
        (
          await pg.query<{ id: string }>(
            `insert into exercises (variation_id, position, lineage_id, name, sets, measurement)
             values ($1, 0, gen_random_uuid(), $2, 3, 'reps') returning id`,
            [v, name],
          )
        ).rows[0].id,
      );
    }
    const sessionIds: string[] = [];
    for (let i = 0; i < 2; i++) {
      sessionIds.push(
        (
          await pg.query<{ id: string }>(
            `insert into sessions (day_id, variation_id, user_id) values ($1, $2, $3) returning id`,
            [d, v, u],
          )
        ).rows[0].id,
      );
    }
    const old = [
      [sessionIds[0], exIds[0], "Smith"],
      [sessionIds[0], exIds[1], "felt weak"],
      [sessionIds[1], exIds[0], "machine taken"],
    ];
    for (const [s, e, n] of old) {
      await pg.query(`insert into session_notes (session_id, exercise_id, note) values ($1, $2, $3)`, [
        s,
        e,
        n,
      ]);
    }

    await run("0008_per_set_notes");

    const moved = (
      await pg.query<{ session_id: string; exercise_id: string; set_number: number; note: string }>(
        `select session_id, exercise_id, set_number, note from set_notes order by note`,
      )
    ).rows;
    const byNote = (a: unknown[], b: unknown[]) => String(a[3]).localeCompare(String(b[3]));
    expect(
      moved.map((r) => [r.session_id, r.exercise_id, r.set_number, r.note]).sort(byNote),
    ).toEqual(old.map(([s, e, n]) => [s, e, 1, n]).sort(byNote));
    const kept = await pg.query(`select count(*)::int as n from session_notes`);
    expect((kept.rows[0] as { n: number }).n).toBe(3);
    await pg.close();
  });
});

