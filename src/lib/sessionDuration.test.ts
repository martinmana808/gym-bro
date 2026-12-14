import { describe, expect, it } from "vitest";
import { activeSpan, sessionDurationSeconds } from "./sessionDuration";

const ms = (iso: string) => new Date(iso).getTime();

describe("how long a session took", () => {
  it("is finish minus start minus pauses, for an ordinary session", () => {
    const span = activeSpan({
      startedAtMs: ms("2026-12-10T23:56:57Z"),
      finishedAtMs: ms("2026-12-11T00:55:13Z"),
      pausedMs: 5 * 60_000,
      loggedAtMs: [ms("2026-12-10T23:59:00Z"), ms("2026-12-11T00:50:04Z")],
    });
    expect(span.leftOpen).toBe(false);
    expect(Math.round(span.durationSeconds / 60)).toBe(53);
  });

  it("ends at the last set for a session left open for days (12/12 → 14/12)", () => {
    const span = activeSpan({
      startedAtMs: ms("2026-12-12T20:14:07Z"), // 17:14
      finishedAtMs: ms("2026-12-14T15:32:48Z"), // 14/12 12:32
      pausedMs: 84 * 60_000,
      loggedAtMs: [
        ms("2026-12-12T20:17:18Z"),
        ms("2026-12-12T20:51:24Z"), // 17:51, the last set that day
        ms("2026-12-14T15:32:37Z"), // typed in on the 14th
        ms("2026-12-14T15:32:45Z"),
      ],
    });
    expect(span.leftOpen).toBe(true);
    expect(span.endedAtMs).toBe(ms("2026-12-12T20:51:24Z"));
    expect(Math.round(span.durationSeconds / 60)).toBe(37);
  });

  it("reads the rows the queries hand it", () => {
    const seconds = sessionDurationSeconds(
      { startedAt: new Date("2026-12-12T20:00:00Z"), finishedAt: new Date("2026-12-12T20:30:00Z"), pausedMs: 0 },
      [{ createdAt: new Date("2026-12-12T20:10:00Z") }],
    );
    expect(seconds).toBe(1800);
  });
});
