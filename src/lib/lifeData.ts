// Life data status: whether a finished session's block made it into
// Gym-bro.md in Martin's Drive. The Mac writes the file (scripts/lifedata.mjs
// --live) and reports back after every check; this turns that report into the
// one small line the session and History show. Pure, so every state is
// testable without a database or a clock.

export const TZ = "America/Argentina/Buenos_Aires";
/** His day runs 04:00 to 03:59, the same rule as the file itself. */
const DAY_STARTS_AT_HOUR = 4;
/**
 * Sessions finished this long before the Mac first reported in get no line:
 * they are older than the feature. Its first check re-reads the 8 closed days,
 * so anything newer is confirmed by then.
 */
export const BEFORE_FIRST_REPORT_MS = 8 * 86_400_000;

/** The Mac, as it last reported in. */
export type LifeDataMac = {
  userEmail: string | null;
  firstSeenAt: Date;
  lastAttemptAt: Date;
  lastOkAt: Date | null;
  lastError: string | null;
  lastErrorAt: Date | null;
};

export type LifeDataStatus =
  | { kind: "written"; at: Date }
  | { kind: "waiting" }
  | { kind: "failed"; reason: string };

/** What the page needs to draw the line. Plain data, so it crosses to the client. */
export type LifeDataView = { kind: LifeDataStatus["kind"]; text: string };

/**
 * One session's status, or null when there is nothing to say: the Mac has
 * never reported (the feature isn't on), it writes someone else's sessions, or
 * the session is older than the feature.
 *
 * - written: its block is the last one for its day in the file.
 * - failed: the Mac's latest check came after the finish and failed.
 * - waiting: the Mac hasn't checked since the finish (asleep, off, no
 *   connection, or simply not its minute yet).
 */
export function lifeDataStatus(input: {
  finishedAt: Date | null;
  writtenAt: Date | null;
  mac: LifeDataMac | null;
  userEmail?: string | null;
}): LifeDataStatus | null {
  const { finishedAt, writtenAt, mac } = input;
  if (!mac || !finishedAt) return null;
  if (mac.userEmail && input.userEmail !== undefined && mac.userEmail !== input.userEmail) return null;
  if (writtenAt) return { kind: "written", at: writtenAt };
  if (finishedAt.getTime() < mac.firstSeenAt.getTime() - BEFORE_FIRST_REPORT_MS) return null;
  if (mac.lastError && mac.lastErrorAt && mac.lastErrorAt.getTime() >= finishedAt.getTime()) {
    return { kind: "failed", reason: plainReason(mac.lastError) };
  }
  return { kind: "waiting" };
}

/**
 * The Mac's reason in a few plain words. What it logs is technical
 * ("connect ECONNREFUSED 127.0.0.1:5432"); the phone says what it means. An
 * unknown reason is shown as it came, shortened.
 */
export function plainReason(raw: string): string {
  const r = raw.trim();
  if (/LIFEDATA_DATABASE_URL/.test(r)) return "a la Mac le falta la dirección de la base";
  if (/Life data|LIFE_DATA_DIR|CloudStorage|Drive/i.test(r)) return "la Mac no encuentra Life data en Drive";
  if (/password authentication|authentication failed|role .* does not exist|database .* does not exist|SASL/i.test(r))
    return "la base no aceptó a la Mac";
  if (
    /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ENETUNREACH|EHOSTUNREACH|CONNECT_TIMEOUT|getaddrinfo|timeout|socket/i.test(
      r,
    )
  )
    return "la Mac no llega a la base";
  if (/EACCES|EPERM|ENOSPC|EROFS|EIO\b/.test(r)) return "no se pudo guardar el archivo en Drive";
  return r.length > 60 ? `${r.slice(0, 59).trimEnd()}…` : r || "motivo desconocido";
}

const parts = (d: Date) => {
  const got: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d))
    got[p.type] = p.value;
  if (got.hour === "24") got.hour = "00";
  return got;
};

const lifeDay = (d: Date) => {
  const p = parts(new Date(d.getTime() - DAY_STARTS_AT_HOUR * 3600_000));
  return `${p.year}-${p.month}-${p.day}`;
};

/**
 * The line itself, in Martin's words. The time is Buenos Aires time; when the
 * block was written on a later day than the session (a Mac that was off, or a
 * session confirmed when the line was switched on), the date comes too.
 */
export function lifeDataText(status: LifeDataStatus, sessionStartedAt: Date): string {
  if (status.kind === "waiting") return "Life data: esperando a la Mac";
  if (status.kind === "failed") return `Life data: no se pudo escribir (${status.reason})`;
  const p = parts(status.at);
  const time = `${p.hour}:${p.minute}`;
  return lifeDay(status.at) === lifeDay(sessionStartedAt)
    ? `Life data: escrito ${time}`
    : `Life data: escrito ${p.day}/${p.month} ${time}`;
}

export function lifeDataView(status: LifeDataStatus | null, sessionStartedAt: Date): LifeDataView | null {
  return status ? { kind: status.kind, text: lifeDataText(status, sessionStartedAt) } : null;
}

// ---------------------------------------------------------------- the report

/** What the Mac sends after each check (see statusPayload in scripts/lifedata.mjs). */
export type LifeDataReport = {
  at: Date;
  ok: boolean;
  error: string | null;
  userEmail: string | null;
  written: { sessionId: string; appendedAt: Date | null }[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const dateOf = (v: unknown): Date | null => {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Check a report from the Mac and bring its clock into line: nothing is
 * dated in the future, so a Mac a few minutes ahead can't make a later
 * failure look older than it is. Null when it isn't a report.
 */
export function parseReport(body: unknown, now = new Date()): LifeDataReport | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  const at = dateOf(b.at);
  if (!at || typeof b.ok !== "boolean") return null;
  const clamp = (d: Date) => (d.getTime() > now.getTime() ? now : d);
  const written = Array.isArray(b.written) ? b.written : [];
  if (written.length > 500) return null;
  const rows: LifeDataReport["written"] = [];
  for (const w of written) {
    if (!w || typeof w !== "object") return null;
    const { sessionId, appendedAt } = w as Record<string, unknown>;
    if (typeof sessionId !== "string" || !UUID.test(sessionId)) return null;
    const appended = appendedAt == null ? null : dateOf(appendedAt);
    if (appendedAt != null && !appended) return null;
    rows.push({ sessionId, appendedAt: appended ? clamp(appended) : null });
  }
  const error = typeof b.error === "string" && b.error.trim() ? b.error.trim().slice(0, 300) : null;
  return {
    at: clamp(at),
    ok: b.ok,
    error: b.ok ? null : (error ?? "unknown error"),
    userEmail: typeof b.userEmail === "string" && b.userEmail.trim() ? b.userEmail.trim() : null,
    written: b.ok ? rows : [],
  };
}

/** A table that isn't there yet: production before the 0009 migration. */
export function isMissingTable(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string }; message?: string } | null;
  return (
    err?.code === "42P01" ||
    err?.cause?.code === "42P01" ||
    /relation "lifedata_\w+" does not exist/.test(String(err?.message ?? ""))
  );
}
