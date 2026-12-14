import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/db";
import {
  isMissingTable,
  lifeDataStatus,
  lifeDataView,
  type LifeDataMac,
  type LifeDataReport,
  type LifeDataView,
} from "@/lib/lifeData";

/**
 * The database side of the Life data status line.
 *
 * Production can be ahead of the 0009 migration (code deployed, tables not
 * made yet): then nothing is shown and nothing breaks. A report that arrives
 * then is refused with a clear answer, which the Mac writes in its log.
 */

const MAC_ID = "mac";

export class LifeDataTablesMissing extends Error {
  constructor() {
    super("the lifedata tables are missing — run the 0009 migration");
    this.name = "LifeDataTablesMissing";
  }
}

/** Save what the Mac reported after a check. */
export async function recordLifeDataReport(report: LifeDataReport): Promise<{ sessions: number }> {
  const db = await getDb();
  try {
    await db
      .insert(schema.lifedataMac)
      .values({
        id: MAC_ID,
        userEmail: report.userEmail,
        firstSeenAt: report.at,
        lastAttemptAt: report.at,
        lastOkAt: report.ok ? report.at : null,
        lastError: report.ok ? null : report.error,
        lastErrorAt: report.ok ? null : report.at,
      })
      .onConflictDoUpdate({
        target: schema.lifedataMac.id,
        set: report.ok
          ? {
              userEmail: sql`coalesce(excluded.user_email, ${schema.lifedataMac.userEmail})`,
              lastAttemptAt: report.at,
              lastOkAt: report.at,
              lastError: null,
              lastErrorAt: null,
            }
          : {
              userEmail: sql`coalesce(excluded.user_email, ${schema.lifedataMac.userEmail})`,
              lastAttemptAt: report.at,
              lastError: report.error,
              lastErrorAt: report.at,
            },
      });

    if (!report.written.length) return { sessions: 0 };
    // Only sessions that exist: one deleted since the check would break the
    // foreign key and lose the whole report.
    const ids = [...new Set(report.written.map((w) => w.sessionId))];
    const known = new Set(
      (
        await db
          .select({ id: schema.sessions.id })
          .from(schema.sessions)
          .where(inArray(schema.sessions.id, ids))
      ).map((r) => r.id),
    );
    // One entry per session; an append anywhere in the report wins.
    const bySession = new Map<string, Date | null>();
    for (const w of report.written) {
      if (!known.has(w.sessionId)) continue;
      bySession.set(w.sessionId, w.appendedAt ?? bySession.get(w.sessionId) ?? null);
    }
    const appended = [...bySession].filter(([, at]) => at).map(([id, at]) => ({ sessionId: id, writtenAt: at! }));
    const confirmed = [...bySession].filter(([, at]) => !at).map(([id]) => ({ sessionId: id, writtenAt: report.at }));
    // Appended in this check: the time moves on to now.
    if (appended.length) {
      await db
        .insert(schema.lifedataWrites)
        .values(appended)
        .onConflictDoUpdate({
          target: schema.lifedataWrites.sessionId,
          set: { writtenAt: sql`excluded.written_at` },
        });
    }
    // Already in the file: keeps the time it was first written (or confirmed).
    if (confirmed.length) {
      await db.insert(schema.lifedataWrites).values(confirmed).onConflictDoNothing();
    }
    return { sessions: known.size };
  } catch (e) {
    if (isMissingTable(e)) throw new LifeDataTablesMissing();
    throw e;
  }
}

/** The Mac's row, or null when it has never reported or the tables aren't there. */
async function readMac(): Promise<LifeDataMac | null> {
  const db = await getDb();
  const row = await db.query.lifedataMac.findFirst({ where: eq(schema.lifedataMac.id, MAC_ID) });
  return row ?? null;
}

/**
 * The Life data line for each of these sessions (all one user's), by id.
 * Sessions with nothing to say are left out. Never throws: a missing table or
 * any other trouble just means no line.
 */
export async function lifeDataViews(
  userId: string,
  sessions: { id: string; startedAt: Date; finishedAt: Date | null }[],
): Promise<Map<string, LifeDataView>> {
  const out = new Map<string, LifeDataView>();
  if (!sessions.length) return out;
  try {
    const mac = await readMac();
    if (!mac) return out;
    const db = await getDb();
    const user = await db.query.users.findFirst({ where: eq(schema.users.id, userId) });
    const written = new Map(
      (
        await db
          .select()
          .from(schema.lifedataWrites)
          .where(inArray(schema.lifedataWrites.sessionId, sessions.map((s) => s.id)))
      ).map((w) => [w.sessionId, w.writtenAt]),
    );
    for (const s of sessions) {
      const view = lifeDataView(
        lifeDataStatus({
          finishedAt: s.finishedAt,
          writtenAt: written.get(s.id) ?? null,
          mac,
          userEmail: user?.email ?? null,
        }),
        s.startedAt,
      );
      if (view) out.set(s.id, view);
    }
  } catch (e) {
    if (!isMissingTable(e)) console.error("[lifedata] status read failed:", e);
  }
  return out;
}
