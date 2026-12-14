import { describe, expect, it } from "vitest";
import {
  BEFORE_FIRST_REPORT_MS,
  isMissingTable,
  lifeDataStatus,
  lifeDataText,
  parseReport,
  plainReason,
  type LifeDataMac,
} from "./lifeData";

const at = (iso: string) => new Date(iso);
// 21:55 in Buenos Aires on 10/12.
const finishedAt = at("2026-12-11T00:55:00Z");
const startedAt = at("2026-12-10T23:56:00Z");

const mac = (over: Partial<LifeDataMac> = {}): LifeDataMac => ({
  userEmail: "martin@example.test",
  firstSeenAt: at("2026-12-01T12:00:00Z"),
  lastAttemptAt: at("2026-12-11T00:50:00Z"),
  lastOkAt: at("2026-12-11T00:50:00Z"),
  lastError: null,
  lastErrorAt: null,
  ...over,
});

describe("the Life data line", () => {
  it("says written, with the time it went into the file", () => {
    const status = lifeDataStatus({ finishedAt, writtenAt: at("2026-12-11T00:56:10Z"), mac: mac() });
    expect(status).toEqual({ kind: "written", at: at("2026-12-11T00:56:10Z") });
    expect(lifeDataText(status!, startedAt)).toBe("Life data: escrito 21:56");
  });

  it("dates a block written on a later day", () => {
    const text = lifeDataText({ kind: "written", at: at("2026-12-12T07:06:00Z") }, startedAt);
    expect(text).toBe("Life data: escrito 12/12 04:06");
    // 01:30 the same night still belongs to his day (it runs to 03:59).
    expect(lifeDataText({ kind: "written", at: at("2026-12-11T04:30:00Z") }, startedAt)).toBe(
      "Life data: escrito 01:30",
    );
  });

  it("waits for the Mac when it hasn't checked since the finish", () => {
    const status = lifeDataStatus({ finishedAt, writtenAt: null, mac: mac() });
    expect(status).toEqual({ kind: "waiting" });
    expect(lifeDataText(status!, startedAt)).toBe("Life data: esperando a la Mac");
    // Its last check failed, but before he finished: it hasn't tried since.
    const before = mac({ lastError: "connect ECONNREFUSED", lastErrorAt: at("2026-12-11T00:40:00Z") });
    expect(lifeDataStatus({ finishedAt, writtenAt: null, mac: before })).toEqual({ kind: "waiting" });
  });

  it("says it couldn't, and why, when the Mac checked after the finish and failed", () => {
    const failed = mac({
      lastAttemptAt: at("2026-12-11T00:57:00Z"),
      lastError: "connect ECONNREFUSED 127.0.0.1:5432",
      lastErrorAt: at("2026-12-11T00:57:00Z"),
    });
    const status = lifeDataStatus({ finishedAt, writtenAt: null, mac: failed });
    expect(status).toEqual({ kind: "failed", reason: "la Mac no llega a la base" });
    expect(lifeDataText(status!, startedAt)).toBe(
      "Life data: no se pudo escribir (la Mac no llega a la base)",
    );
    // Once it is in the file, that is what counts.
    expect(lifeDataStatus({ finishedAt, writtenAt: at("2026-12-11T01:02:00Z"), mac: failed })?.kind).toBe(
      "written",
    );
  });

  it("says nothing before the Mac ever reported, to someone else, or for sessions from before", () => {
    expect(lifeDataStatus({ finishedAt, writtenAt: null, mac: null })).toBeNull();
    expect(
      lifeDataStatus({ finishedAt, writtenAt: null, mac: mac(), userEmail: "dev@localhost" }),
    ).toBeNull();
    expect(
      lifeDataStatus({ finishedAt, writtenAt: null, mac: mac(), userEmail: "martin@example.test" }),
    ).toEqual({ kind: "waiting" });
    const old = new Date(mac().firstSeenAt.getTime() - BEFORE_FIRST_REPORT_MS - 60_000);
    expect(lifeDataStatus({ finishedAt: old, writtenAt: null, mac: mac() })).toBeNull();
    expect(lifeDataStatus({ finishedAt: null, writtenAt: null, mac: mac() })).toBeNull();
  });

  it("puts the Mac's reasons in plain words", () => {
    expect(plainReason("write CONNECT_TIMEOUT")).toBe("la Mac no llega a la base");
    expect(plainReason("getaddrinfo ENOTFOUND ep-x.neon.tech")).toBe("la Mac no llega a la base");
    expect(plainReason('no "Life data" folder found — set LIFE_DATA_DIR')).toBe(
      "la Mac no encuentra Life data en Drive",
    );
    expect(plainReason('password authentication failed for user "x"')).toBe("la base no aceptó a la Mac");
    expect(plainReason("no LIFEDATA_DATABASE_URL (env or .env.lifedata)")).toBe(
      "a la Mac le falta la dirección de la base",
    );
    expect(plainReason("EACCES: permission denied, open '/x/Gym-bro.md'")).toBe(
      "no se pudo guardar el archivo en Drive",
    );
    expect(plainReason("x".repeat(100))).toHaveLength(60);
  });
});

describe("the Mac's report", () => {
  const now = at("2026-12-14T18:00:00Z");
  const id = "11111111-1111-4111-8111-111111111111";

  it("reads a good one", () => {
    expect(
      parseReport(
        {
          at: "2026-12-14T17:59:00Z",
          ok: true,
          error: null,
          userEmail: "martin@example.test",
          written: [{ sessionId: id, appendedAt: "2026-12-14T17:59:00Z" }, { sessionId: id, appendedAt: null }],
        },
        now,
      ),
    ).toEqual({
      at: at("2026-12-14T17:59:00Z"),
      ok: true,
      error: null,
      userEmail: "martin@example.test",
      written: [
        { sessionId: id, appendedAt: at("2026-12-14T17:59:00Z") },
        { sessionId: id, appendedAt: null },
      ],
    });
  });

  it("keeps a failure's reason and never dates anything in the future", () => {
    const r = parseReport({ at: "2026-12-14T18:05:00Z", ok: false, error: "  ECONNREFUSED  " }, now);
    expect(r).toMatchObject({ at: now, ok: false, error: "ECONNREFUSED", written: [] });
    expect(parseReport({ at: now.toISOString(), ok: false }, now)?.error).toBe("unknown error");
  });

  it("refuses anything that isn't one", () => {
    expect(parseReport(null)).toBeNull();
    expect(parseReport({ ok: true })).toBeNull();
    expect(parseReport({ at: "nope", ok: true })).toBeNull();
    expect(parseReport({ at: now.toISOString(), ok: true, written: [{ sessionId: "x" }] })).toBeNull();
    expect(
      parseReport({ at: now.toISOString(), ok: true, written: [{ sessionId: id, appendedAt: "x" }] }),
    ).toBeNull();
  });

  it("knows a missing table when it sees one", () => {
    expect(isMissingTable({ code: "42P01" })).toBe(true);
    expect(isMissingTable({ cause: { code: "42P01" } })).toBe(true);
    expect(isMissingTable(new Error('relation "lifedata_mac" does not exist'))).toBe(true);
    expect(isMissingTable(new Error("connection refused"))).toBe(false);
  });
});
