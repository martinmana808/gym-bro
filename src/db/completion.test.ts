/**
 * The History tab's completion figure, against a real Postgres (PGlite, in
 * memory): an exercise with no target weight is scored as volume against the
 * previous session's weights, so a heavier set with fewer reps isn't less work.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "./schema";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const db = drizzle(new PGlite(), { schema });
(globalThis as { __gymDb?: unknown }).__gymDb = migrate(db, { migrationsFolder: "./drizzle" }).then(
  () => db,
);

const { writeSet } = await import("./sessionWrites");
const { listRecentSessions, getHistoryTotals } = await import("./queries");

let userId = "";
let dayId = "";
let variationId = "";
let exerciseId = "";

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
  // No target weight: before, this was scored on reps alone.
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

async function finishedSession(day: string, sets: [number, number][]) {
  const [s] = await db
    .insert(schema.sessions)
    .values({
      dayId,
      variationId,
      userId,
      startedAt: new Date(`${day}T20:00:00Z`),
      finishedAt: new Date(`${day}T21:00:00Z`),
    })
    .returning();
  for (const [i, [weight, reps]] of sets.entries()) {
    await writeSet(s.id, { exerciseId, setNumber: i + 1, weight, reps, timeSeconds: null });
  }
  return s;
}

describe("completion counts volume, not reps", () => {
  it("scores heavier sets with fewer reps above plan, and lighter extra reps below", async () => {
    const first = await finishedSession("2026-12-01", [
      [40, 10],
      [40, 10],
      [40, 10],
    ]);
    // Heavier, fewer reps: 1300 kg against last time's 1200 → 108%. By reps
    // alone this read as 87%.
    const heavier = await finishedSession("2026-12-08", [
      [50, 9],
      [50, 9],
      [50, 8],
    ]);
    // Lighter, more reps, against 50 kg: 990 kg of 1500 → 66%. By reps alone
    // this read as 110%.
    const lighter = await finishedSession("2026-12-14", [
      [30, 11],
      [30, 11],
      [30, 11],
    ]);

    const byId = new Map((await listRecentSessions(userId)).map((h) => [h.sessionId, h]));
    // Nothing before the first session to weigh it against: reps, as before.
    expect(byId.get(first.id)!.completion).toBe(100);
    expect(byId.get(heavier.id)!.completion).toBe(108);
    expect(byId.get(lighter.id)!.completion).toBe(66);

    const totals = await getHistoryTotals(userId);
    // planned 30 + 1200 + 1500, actual 30 + 1300 + 990
    expect(totals.completion).toBe(Math.round((2320 / 2730) * 100));
  });
});
