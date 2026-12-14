/**
 * The Life data status line against a real Postgres (PGlite, in memory,
 * migrated with the app's own migrations): the Mac's report coming in through
 * POST /api/lifedata/status, and the line the session page and History read.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";
import * as schema from "./schema";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
let signedIn: string | null = null;
vi.mock("@/auth", () => ({ auth: async () => (signedIn ? { user: { id: signedIn } } : null) }));

const client = new PGlite();
const db = drizzle(client, { schema });
(globalThis as { __gymDb?: unknown }).__gymDb = migrate(db, { migrationsFolder: "./drizzle" }).then(
  () => db,
);

const { lifeDataViews, recordLifeDataReport } = await import("./lifeData");
const { POST, GET } = await import("@/app/api/lifedata/status/route");

const TOKEN = "test-token-not-a-secret";
const at = (iso: string) => new Date(iso);
let martin = "";
let other = "";
let dayId = "";
let variationId = "";

async function finishedSession(userId: string, startedAt: string, finishedAt: string) {
  const [s] = await db
    .insert(schema.sessions)
    .values({ dayId, variationId, userId, startedAt: at(startedAt), finishedAt: at(finishedAt) })
    .returning();
  return s;
}

const post = (body: unknown, token: string | null = TOKEN) =>
  POST(
    new Request("http://app.test/api/lifedata/status", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  );

const viewOf = async (s: { id: string; startedAt: Date; finishedAt: Date | null }, userId = martin) =>
  (await lifeDataViews(userId, [s])).get(s.id) ?? null;

beforeAll(async () => {
  await (globalThis as { __gymDb?: Promise<unknown> }).__gymDb;
  const [u] = await db.insert(schema.users).values({ email: "martin@example.test" }).returning();
  martin = u.id;
  const [o] = await db.insert(schema.users).values({ email: "dev@localhost" }).returning();
  other = o.id;
  const [p] = await db.insert(schema.programs).values({ userId: martin, name: "Push" }).returning();
  const [d] = await db.insert(schema.days).values({ programId: p.id, position: 0, name: "Day 1" }).returning();
  dayId = d.id;
  const [v] = await db.insert(schema.variations).values({ dayId, position: 0, name: "Week 1" }).returning();
  variationId = v.id;
});

beforeEach(async () => {
  await db.delete(schema.lifedataMac);
  await db.delete(schema.sessions);
  vi.stubEnv("LIFEDATA_STATUS_TOKEN", TOKEN);
  signedIn = martin;
});

describe("the Mac reporting in", () => {
  it("is not there at all without a token on the server, and refuses a wrong one", async () => {
    vi.stubEnv("LIFEDATA_STATUS_TOKEN", "");
    expect((await post({ at: new Date().toISOString(), ok: true })).status).toBe(404);
    vi.stubEnv("LIFEDATA_STATUS_TOKEN", TOKEN);
    expect((await post({ at: new Date().toISOString(), ok: true }, "wrong")).status).toBe(401);
    expect((await post({ at: new Date().toISOString(), ok: true }, null)).status).toBe(401);
    expect((await post({ nonsense: true })).status).toBe(400);
  });

  it("shows nothing until the Mac has reported once", async () => {
    const s = await finishedSession(martin, "2026-12-10T23:56:00Z", "2026-12-11T00:55:00Z");
    expect(await viewOf(s)).toBeNull();
  });

  it("goes from waiting to written, with the time it was appended", async () => {
    // The Mac checked at 21:50, before he finished at 21:55.
    await post({ at: "2026-12-11T00:50:00Z", ok: true, userEmail: "martin@example.test", written: [] });
    const s = await finishedSession(martin, "2026-12-10T23:56:00Z", "2026-12-11T00:55:00Z");
    expect(await viewOf(s)).toEqual({ kind: "waiting", text: "Life data: esperando a la Mac" });

    const res = await post({
      at: "2026-12-11T00:56:10Z",
      ok: true,
      userEmail: "martin@example.test",
      written: [{ sessionId: s.id, appendedAt: "2026-12-11T00:56:10Z" }],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, sessions: 1 });
    expect(await viewOf(s)).toEqual({ kind: "written", text: "Life data: escrito 21:56" });

    // Later checks only confirm it: the time it was written stays.
    await post({ at: "2026-12-11T01:30:00Z", ok: true, written: [{ sessionId: s.id, appendedAt: null }] });
    expect((await viewOf(s))?.text).toBe("Life data: escrito 21:56");
    // A rewrite (he edited a set) moves it on.
    await post({
      at: "2026-12-11T01:40:00Z",
      ok: true,
      written: [{ sessionId: s.id, appendedAt: "2026-12-11T01:40:00Z" }],
    });
    expect((await viewOf(s))?.text).toBe("Life data: escrito 22:40");
  });

  it("says it couldn't write, and why, then written once the Mac recovers", async () => {
    await post({ at: "2026-12-11T00:50:00Z", ok: true, userEmail: "martin@example.test" });
    const s = await finishedSession(martin, "2026-12-10T23:56:00Z", "2026-12-11T00:55:00Z");

    await post({ at: "2026-12-11T00:56:00Z", ok: false, error: "connect ECONNREFUSED 127.0.0.1:5999" });
    expect(await viewOf(s)).toEqual({
      kind: "failed",
      text: "Life data: no se pudo escribir (la Mac no llega a la base)",
    });
    const [row] = await db.select().from(schema.lifedataMac);
    expect(row).toMatchObject({
      userEmail: "martin@example.test", // a failure doesn't forget whose data it is
      lastError: "connect ECONNREFUSED 127.0.0.1:5999",
      lastOkAt: at("2026-12-11T00:50:00Z"),
    });

    await post({
      at: "2026-12-11T01:01:00Z",
      ok: true,
      written: [{ sessionId: s.id, appendedAt: "2026-12-11T01:01:00Z" }],
    });
    expect((await viewOf(s))?.text).toBe("Life data: escrito 22:01");
    const [after] = await db.select().from(schema.lifedataMac);
    expect(after).toMatchObject({ lastError: null, lastErrorAt: null, firstSeenAt: at("2026-12-11T00:50:00Z") });
  });

  it("ignores a session that no longer exists rather than losing the report", async () => {
    const s = await finishedSession(martin, "2026-12-10T23:56:00Z", "2026-12-11T00:55:00Z");
    const res = await post({
      at: "2026-12-11T00:56:00Z",
      ok: true,
      written: [
        { sessionId: "99999999-9999-4999-8999-999999999999", appendedAt: null },
        { sessionId: s.id, appendedAt: "2026-12-11T00:56:00Z" },
      ],
    });
    expect(await res.json()).toEqual({ ok: true, sessions: 1 });
  });

  it("shows the line only to the person the Mac writes for", async () => {
    await post({ at: "2026-12-11T00:50:00Z", ok: true, userEmail: "martin@example.test" });
    const theirs = await finishedSession(other, "2026-12-10T23:56:00Z", "2026-12-11T00:55:00Z");
    expect(await viewOf(theirs, other)).toBeNull();
  });
});

describe("the session page asking while it waits", () => {
  it("answers for the signed-in user's own session only", async () => {
    await post({ at: "2026-12-11T00:50:00Z", ok: true, userEmail: "martin@example.test" });
    const s = await finishedSession(martin, "2026-12-10T23:56:00Z", "2026-12-11T00:55:00Z");
    const ask = (id: string) => GET(new Request(`http://app.test/api/lifedata/status?session=${id}`));

    expect(await (await ask(s.id)).json()).toEqual({
      view: { kind: "waiting", text: "Life data: esperando a la Mac" },
    });
    signedIn = other;
    expect((await ask(s.id)).status).toBe(404);
    signedIn = null;
    expect((await ask(s.id)).status).toBe(401);
  });
});

describe("before the 0009 migration (production a step behind)", () => {
  it("shows no line and refuses reports with a clear reason, without breaking anything", async () => {
    const s = await finishedSession(martin, "2026-12-10T23:56:00Z", "2026-12-11T00:55:00Z");
    await db.execute(sql`alter table lifedata_writes rename to lifedata_writes_gone`);
    await db.execute(sql`alter table lifedata_mac rename to lifedata_mac_gone`);
    try {
      expect(await lifeDataViews(martin, [s])).toEqual(new Map());
      const res = await post({ at: "2026-12-11T00:56:00Z", ok: true, written: [] });
      expect(res.status).toBe(503);
      expect((await res.json()).error).toMatch(/run the 0009 migration/);
      await expect(
        recordLifeDataReport({ at: new Date(), ok: true, error: null, userEmail: null, written: [] }),
      ).rejects.toThrow(/0009/);
    } finally {
      await db.execute(sql`alter table lifedata_writes_gone rename to lifedata_writes`);
      await db.execute(sql`alter table lifedata_mac_gone rename to lifedata_mac`);
    }
  });
});
