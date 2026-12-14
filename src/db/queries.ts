import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb, schema } from "@/db";
import type { Block, Exercise, Session, SetLog, SetNote, Variation, Workout } from "@/db/schema";
import {
  buildSteps,
  formatExerciseSessionCell,
  formatTarget,
  formatTargetWeight,
  groupExercisesIntoBlocks,
  sessionTotals,
  type SetStep,
} from "@/lib/workout";
import { formatStepTarget, type ActiveSessionInput } from "@/lib/activeSession";
import { deriveWeeks, missingCells, type WeekCol } from "@/lib/weeks";
import { buildSheetRows, type SheetRow, type SheetWeekMeta } from "@/lib/sheet";
import { completionOf, percentOf, type Completion, type CompletionExercise } from "@/lib/completion";
import { sessionDurationSeconds } from "@/lib/sessionDuration";

/**
 * A skipped set lives in the same table as a logged one, flagged. Every
 * "what did I actually do" read wants the logged ones only — volume, reps,
 * completion and history all treat a skip as zero, which is the point of it.
 * The two places that care about the distinction ask for it explicitly.
 */
const realLogsOnly = eq(schema.setLogs.skipped, false);

export type WorkoutStructure = {
  workout: Workout;
  blocks: (Block & { exercises: Exercise[] })[];
};

/** The single "Base" variation of a day (Stage 1 has exactly one per day). */
async function dayView(dayId: string, userId: string) {
  const db = await getDb();
  const day = await db.query.days.findFirst({ where: eq(schema.days.id, dayId) });
  if (!day) return null;
  const program = await db.query.programs.findFirst({
    where: and(eq(schema.programs.id, day.programId), eq(schema.programs.userId, userId)),
  });
  if (!program) return null;
  const variation = await db.query.variations.findFirst({
    where: eq(schema.variations.dayId, dayId),
    orderBy: asc(schema.variations.position),
  });
  const workout: Workout = {
    id: day.id,
    programId: program.id,
    userId: program.userId,
    name: day.name,
    defaultRestSeconds: day.defaultRestSeconds,
    createdAt: program.createdAt,
  };
  return { day, program, variation, workout };
}

async function ownedDayWorkout(dayId: string, userId: string): Promise<Workout | null> {
  const db = await getDb();
  const day = await db.query.days.findFirst({ where: eq(schema.days.id, dayId) });
  if (!day) return null;
  const program = await db.query.programs.findFirst({
    where: and(eq(schema.programs.id, day.programId), eq(schema.programs.userId, userId)),
  });
  if (!program) return null;
  return {
    id: day.id,
    programId: program.id,
    userId: program.userId,
    name: day.name,
    defaultRestSeconds: day.defaultRestSeconds,
    createdAt: program.createdAt,
  };
}

export async function listDayVariations(dayId: string, userId: string): Promise<Variation[]> {
  const db = await getDb();
  const workout = await ownedDayWorkout(dayId, userId);
  if (!workout) return [];
  return db.query.variations.findMany({
    where: eq(schema.variations.dayId, dayId),
    orderBy: asc(schema.variations.position),
  });
}

export async function getVariationStructure(
  variationId: string,
  userId: string,
): Promise<(WorkoutStructure & { variation: Variation }) | null> {
  const db = await getDb();
  const variation = await db.query.variations.findFirst({
    where: eq(schema.variations.id, variationId),
  });
  if (!variation) return null;
  const workout = await ownedDayWorkout(variation.dayId, userId);
  if (!workout) return null;
  const exercises = await db.query.exercises.findMany({
    where: eq(schema.exercises.variationId, variationId),
    orderBy: asc(schema.exercises.position),
  });
  const blocks = groupExercisesIntoBlocks(exercises).map((g, i) => ({
    id: g.key,
    position: i,
    exercises: g.exercises,
  }));
  return { workout, blocks, variation };
}

export async function getWorkoutStructure(
  dayId: string,
  userId: string,
): Promise<WorkoutStructure | null> {
  const db = await getDb();
  const first = await db.query.variations.findFirst({
    where: eq(schema.variations.dayId, dayId),
    orderBy: asc(schema.variations.position),
  });
  if (first) return getVariationStructure(first.id, userId);
  const workout = await ownedDayWorkout(dayId, userId);
  return workout ? { workout, blocks: [] } : null;
}

export type WorkoutListItem = Workout & {
  exerciseCount: number;
  lastFinishedAt: Date | null;
  unfinishedSessionId: string | null;
};

export async function listWorkouts(userId: string): Promise<WorkoutListItem[]> {
  const db = await getDb();
  const programs = await db.query.programs.findMany({
    where: eq(schema.programs.userId, userId),
    orderBy: asc(schema.programs.createdAt),
  });
  if (!programs.length) return [];
  const programById = new Map(programs.map((p) => [p.id, p]));
  const days = await db.query.days.findMany({
    where: inArray(schema.days.programId, programs.map((p) => p.id)),
    orderBy: asc(schema.days.position),
  });
  if (!days.length) return [];
  const dayIds = days.map((d) => d.id);
  const variations = await db.query.variations.findMany({
    where: inArray(schema.variations.dayId, dayIds),
    orderBy: asc(schema.variations.position),
  });
  // First variation per day = its Base.
  const baseVarByDay = new Map<string, string>();
  for (const v of variations) if (!baseVarByDay.has(v.dayId)) baseVarByDay.set(v.dayId, v.id);
  const baseVarIds = [...baseVarByDay.values()];
  const exercises = baseVarIds.length
    ? await db.query.exercises.findMany({
        where: inArray(schema.exercises.variationId, baseVarIds),
      })
    : [];
  const sessions = await db.query.sessions.findMany({
    where: inArray(schema.sessions.dayId, dayIds),
    orderBy: desc(schema.sessions.startedAt),
  });
  // Preserve the old ordering: by program.createdAt, then day.position.
  const ordered = [...days].sort((a, b) => {
    const pa = programById.get(a.programId)!.createdAt.getTime();
    const pb = programById.get(b.programId)!.createdAt.getTime();
    return pa - pb || a.position - b.position;
  });
  return ordered.map((d) => {
    const program = programById.get(d.programId)!;
    const baseVarId = baseVarByDay.get(d.id);
    const mine = sessions.filter((s) => s.dayId === d.id);
    return {
      id: d.id,
      programId: program.id,
      userId: program.userId,
      name: d.name,
      defaultRestSeconds: d.defaultRestSeconds,
      createdAt: program.createdAt,
      exerciseCount: exercises.filter((e) => e.variationId === baseVarId).length,
      lastFinishedAt: mine.find((s) => s.finishedAt)?.finishedAt ?? null,
      unfinishedSessionId: mine.find((s) => !s.finishedAt)?.id ?? null,
    };
  });
}

export type WorkoutHistory = {
  sessions: Session[]; // most recent first, finished only
  logsBySession: Record<string, SetLog[]>;
  notesBySession: Record<string, SetNote[]>;
  variationNameBySession: Record<string, string>;
};

export async function getWorkoutHistory(
  dayId: string,
  variationId?: string,
  limit = 6,
): Promise<WorkoutHistory> {
  const db = await getDb();
  // Scope to one week's cell when given, so older weeks aren't truncated by the
  // limit before the per-week filter (a day spans many weeks now).
  const sessions = await db.query.sessions.findMany({
    where: variationId
      ? and(eq(schema.sessions.dayId, dayId), eq(schema.sessions.variationId, variationId))
      : eq(schema.sessions.dayId, dayId),
    orderBy: desc(schema.sessions.startedAt),
  });
  const finished = sessions.filter((s) => s.finishedAt).slice(0, limit);
  const logs = finished.length
    ? await db.query.setLogs.findMany({
        where: and(
          inArray(schema.setLogs.sessionId, finished.map((s) => s.id)),
          realLogsOnly,
        ),
        orderBy: asc(schema.setLogs.setNumber),
      })
    : [];
  const logsBySession: Record<string, SetLog[]> = {};
  for (const s of finished) logsBySession[s.id] = logs.filter((l) => l.sessionId === s.id);
  const notes = finished.length
    ? await db.query.setNotes.findMany({
        where: inArray(schema.setNotes.sessionId, finished.map((s) => s.id)),
        orderBy: asc(schema.setNotes.setNumber),
      })
    : [];
  const notesBySession: Record<string, SetNote[]> = {};
  for (const s of finished) notesBySession[s.id] = notes.filter((n) => n.sessionId === s.id);
  const variationIds = [...new Set(finished.map((s) => s.variationId))];
  const vars = variationIds.length
    ? await db.query.variations.findMany({ where: inArray(schema.variations.id, variationIds) })
    : [];
  const nameById = new Map(vars.map((v) => [v.id, v.name]));
  const variationNameBySession: Record<string, string> = {};
  for (const s of finished) variationNameBySession[s.id] = nameById.get(s.variationId) ?? "";
  return { sessions: finished, logsBySession, notesBySession, variationNameBySession };
}

export async function getUnfinishedSession(dayId: string, userId: string) {
  const db = await getDb();
  const view = await dayView(dayId, userId);
  if (!view) return undefined;
  return db.query.sessions.findFirst({
    where: and(
      eq(schema.sessions.dayId, dayId),
      eq(schema.sessions.userId, userId),
      isNull(schema.sessions.finishedAt),
    ),
    orderBy: desc(schema.sessions.startedAt),
  });
}

export type SessionData = {
  session: Session;
  structure: WorkoutStructure;
  logs: SetLog[];
  /** "exerciseId#setNumber" for each set deliberately skipped this session. */
  skippedKeys: string[];
  previousLogs: SetLog[];
  /** This session's per-set notes only — never the previous session's. */
  notes: SetNote[];
};

export async function getSessionData(
  sessionId: string,
  userId: string,
): Promise<SessionData | null> {
  const db = await getDb();
  const session = await db.query.sessions.findFirst({
    where: and(eq(schema.sessions.id, sessionId), eq(schema.sessions.userId, userId)),
  });
  if (!session) return null;
  const structure = await getVariationStructure(session.variationId, userId);
  if (!structure) return null;
  const rows = await db.query.setLogs.findMany({
    where: eq(schema.setLogs.sessionId, sessionId),
  });
  const logs = rows.filter((l) => !l.skipped);
  const skippedKeys = rows.filter((l) => l.skipped).map((l) => `${l.exerciseId}#${l.setNumber}`);
  const previous = await db.query.sessions.findMany({
    where: and(
      eq(schema.sessions.dayId, session.dayId),
      eq(schema.sessions.variationId, session.variationId),
      eq(schema.sessions.userId, userId),
    ),
    orderBy: desc(schema.sessions.startedAt),
  });
  const prev = previous.find((s) => s.finishedAt && s.startedAt < session.startedAt);
  // Last time's numbers seed this time's fields, so a skip must not seed
  // anything — it has no numbers in it.
  const previousLogs = prev
    ? await db.query.setLogs.findMany({
        where: and(eq(schema.setLogs.sessionId, prev.id), realLogsOnly),
      })
    : [];
  const notes = await db.query.setNotes.findMany({
    where: eq(schema.setNotes.sessionId, sessionId),
  });
  return { session, structure, logs, skippedKeys, previousLogs, notes };
}

/** Insert-only: pad any missing (day, position) cell in a program with an empty
 * variation labelled from the week column. Idempotent; never deletes or moves. */
async function normalizeProgram(programId: string): Promise<void> {
  const db = await getDb();
  const days = await db.query.days.findMany({
    where: eq(schema.days.programId, programId),
    orderBy: asc(schema.days.position),
  });
  if (!days.length) return;
  const vars = await db.query.variations.findMany({
    where: inArray(schema.variations.dayId, days.map((d) => d.id)),
  });
  const byDay = days.map((d) => vars.filter((v) => v.dayId === d.id));
  const weeks = deriveWeeks(byDay.map((vs) => vs.map((v) => ({ position: v.position, name: v.name }))));
  const gaps = missingCells(byDay.map((vs) => vs.map((v) => ({ position: v.position }))), weeks.length);
  if (!gaps.length) return;
  await db.insert(schema.variations).values(
    gaps.map((g) => ({
      dayId: days[g.dayIndex].id,
      position: g.position,
      name: weeks[g.position].name,
    })),
  );
}

export type ProgramListItem = {
  id: string;
  name: string;
  dayCount: number;
  lastFinishedAt: Date | null;
  unfinishedSessionId: string | null;
};

/** One row per program (a "Workout"): day count, last finished session, any
 * unfinished session across its days. */
export async function listPrograms(userId: string): Promise<ProgramListItem[]> {
  const db = await getDb();
  const programs = await db.query.programs.findMany({
    where: eq(schema.programs.userId, userId),
    orderBy: asc(schema.programs.createdAt),
  });
  if (!programs.length) return [];
  const days = await db.query.days.findMany({
    where: inArray(schema.days.programId, programs.map((p) => p.id)),
  });
  const dayIds = days.map((d) => d.id);
  const sessions = dayIds.length
    ? await db.query.sessions.findMany({
        where: inArray(schema.sessions.dayId, dayIds),
        orderBy: desc(schema.sessions.startedAt),
      })
    : [];
  return programs.map((p) => {
    const pd = days.filter((d) => d.programId === p.id);
    const pdIds = new Set(pd.map((d) => d.id));
    const ps = sessions.filter((s) => pdIds.has(s.dayId));
    return {
      id: p.id,
      name: p.name,
      dayCount: pd.length,
      lastFinishedAt: ps.find((s) => s.finishedAt)?.finishedAt ?? null,
      unfinishedSessionId: ps.find((s) => !s.finishedAt)?.id ?? null,
    };
  });
}

export type HubDay = {
  id: string;
  name: string;
  position: number;
  cellVariationId: string | null;
  exerciseCount: number;
  sectionSummary: string;
  unfinishedSessionId: string | null;
  /** Preformatted on the server (client component would mismatch on hydration). */
  lastDoneLabel: string | null;
};
export type ProgramHub = {
  program: { id: string; name: string };
  weeks: WeekCol[];
  selectedWeek: number;
  days: HubDay[];
  /** The day of the most recent finished session — highlighted in the hub. */
  lastDoneDayId: string | null;
};

/** The workout hub: week columns + the days, each resolved to its cell for the
 * selected week. `weekParam` (a position) selects the week; default is the week
 * of the most recent session, else the last week. */
export async function getProgramHub(
  programId: string,
  userId: string,
  weekParam?: number,
): Promise<ProgramHub | null> {
  const db = await getDb();
  const program = await db.query.programs.findFirst({
    where: and(eq(schema.programs.id, programId), eq(schema.programs.userId, userId)),
  });
  if (!program) return null;
  await normalizeProgram(programId);
  const days = await db.query.days.findMany({
    where: eq(schema.days.programId, programId),
    orderBy: asc(schema.days.position),
  });
  const dayIds = days.map((d) => d.id);
  const vars = dayIds.length
    ? await db.query.variations.findMany({
        where: inArray(schema.variations.dayId, dayIds),
        orderBy: asc(schema.variations.position),
      })
    : [];
  const byDay = days.map((d) => vars.filter((v) => v.dayId === d.id));
  const weeks = deriveWeeks(byDay.map((vs) => vs.map((v) => ({ position: v.position, name: v.name }))));
  const sessions = dayIds.length
    ? await db.query.sessions.findMany({
        where: inArray(schema.sessions.dayId, dayIds),
        orderBy: desc(schema.sessions.startedAt),
      })
    : [];
  const finished = sessions.filter((s) => s.finishedAt);
  const anchor = finished[0] ?? sessions[0]; // last session I did → default week
  let selectedWeek = weeks.length ? weeks[weeks.length - 1].position : 0;
  if (weekParam != null && weeks.some((w) => w.position === weekParam)) {
    selectedWeek = weekParam;
  } else if (anchor) {
    const lv = vars.find((v) => v.id === anchor.variationId);
    if (lv) selectedWeek = lv.position;
  }
  const cellVarByDay = new Map<string, string | null>(
    days.map((d, i) => [d.id, byDay[i].find((v) => v.position === selectedWeek)?.id ?? null]),
  );
  const cellIds = [...cellVarByDay.values()].filter((x): x is string => !!x);
  const cellIdSet = new Set(cellIds);
  // "Last done" is scoped to the SELECTED WEEK's cell — when was this day last
  // trained in this week — so it changes as you switch week tabs.
  const lastDoneDayId = finished.find((s) => cellIdSet.has(s.variationId))?.dayId ?? null;
  const exs = cellIds.length
    ? await db.query.exercises.findMany({ where: inArray(schema.exercises.variationId, cellIds) })
    : [];
  const hubDays: HubDay[] = days.map((d) => {
    const cid = cellVarByDay.get(d.id) ?? null;
    const de = exs.filter((e) => e.variationId === cid);
    const sections = [...new Set(de.map((e) => e.sectionName).filter((s): s is string => !!s))];
    const mineThisWeek = sessions.filter((s) => s.dayId === d.id && s.variationId === cid);
    return {
      id: d.id,
      name: d.name,
      position: d.position,
      cellVariationId: cid,
      exerciseCount: de.length,
      sectionSummary: sections.join(" · "),
      unfinishedSessionId: mineThisWeek.find((s) => !s.finishedAt)?.id ?? null,
      lastDoneLabel:
        mineThisWeek
          .find((s) => s.finishedAt)
          ?.finishedAt?.toLocaleDateString(undefined, { month: "short", day: "numeric" }) ?? null,
    };
  });
  return {
    program: { id: program.id, name: program.name },
    weeks,
    selectedWeek,
    days: hubDays,
    lastDoneDayId,
  };
}

/** The variation id for a given (day, week position), or null. Used by the day
 * detail and cell-edit pages. Verifies ownership. */
export async function getDayCellVariationId(
  dayId: string,
  weekPos: number,
  userId: string,
): Promise<string | null> {
  const owned = await ownedDayWorkout(dayId, userId);
  if (!owned) return null;
  const db = await getDb();
  const v = await db.query.variations.findFirst({
    where: and(eq(schema.variations.dayId, dayId), eq(schema.variations.position, weekPos)),
  });
  return v?.id ?? null;
}

export type ProgramSheetDay = { id: string; name: string; weeks: SheetWeekMeta[]; rows: SheetRow[] };
export type ProgramSheet = { program: { id: string; name: string }; days: ProgramSheetDay[] };

/** The whole workout as a spreadsheet: per day, weeks as column groups (Target +
 * a column per finished session), exercises aligned across weeks as rows. */
export async function getProgramSheet(
  programId: string,
  userId: string,
): Promise<ProgramSheet | null> {
  const db = await getDb();
  const program = await db.query.programs.findFirst({
    where: and(eq(schema.programs.id, programId), eq(schema.programs.userId, userId)),
  });
  if (!program) return null;
  const days = await db.query.days.findMany({
    where: eq(schema.days.programId, programId),
    orderBy: asc(schema.days.position),
  });
  const dayIds = days.map((d) => d.id);
  const vars = dayIds.length
    ? await db.query.variations.findMany({
        where: inArray(schema.variations.dayId, dayIds),
        orderBy: asc(schema.variations.position),
      })
    : [];
  const varIds = vars.map((v) => v.id);
  const exercises = varIds.length
    ? await db.query.exercises.findMany({
        where: inArray(schema.exercises.variationId, varIds),
        orderBy: asc(schema.exercises.position),
      })
    : [];
  const sessions = dayIds.length
    ? await db.query.sessions.findMany({
        where: inArray(schema.sessions.dayId, dayIds),
        orderBy: asc(schema.sessions.startedAt),
      })
    : [];
  const finished = sessions.filter((s) => s.finishedAt);
  const logs = finished.length
    ? await db.query.setLogs.findMany({
        where: and(
          inArray(
            schema.setLogs.sessionId,
            finished.map((s) => s.id),
          ),
          realLogsOnly,
        ),
        orderBy: asc(schema.setLogs.setNumber),
      })
    : [];
  const exById = new Map(exercises.map((e) => [e.id, e]));

  const outDays: ProgramSheetDay[] = days.map((day) => {
    const dayVars = vars.filter((v) => v.dayId === day.id);
    const weekMetas: SheetWeekMeta[] = dayVars.map((v) => {
      const vSessions = finished.filter((s) => s.variationId === v.id);
      return {
        position: v.position,
        name: v.name,
        sessions: vSessions.map((s) => ({
          id: s.id,
          label: s.startedAt.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
        })),
      };
    });
    const weeksForRows = dayVars.map((v) => ({
      exercises: exercises
        .filter((e) => e.variationId === v.id)
        .map((e) => ({
          id: e.id,
          lineageId: e.lineageId,
          name: e.name,
          sectionName: e.sectionName,
          weightUnit: e.weightUnit,
          supersetKey: e.supersetKey,
        })),
    }));
    const cell = (exId: string, weekIndex: number) => {
      const e = exById.get(exId)!;
      const target = formatTarget(e) + (e.targetWeight != null ? ` · ${formatTargetWeight(e)}` : "");
      const meta = weekMetas[weekIndex];
      const sessionStrings = meta.sessions.map((s) => {
        const cellLogs = logs.filter((l) => l.sessionId === s.id && l.exerciseId === exId);
        return formatExerciseSessionCell(e, cellLogs);
      });
      return { target, sessions: sessionStrings };
    };
    const rows = buildSheetRows(weeksForRows, cell);
    return { id: day.id, name: day.name, weeks: weekMetas, rows };
  });
  return { program: { id: program.id, name: program.name }, days: outDays };
}

export type ActiveSessionSummary = {
  sessionId: string;
  programId: string;
  dayId: string;
} & ActiveSessionInput;

/**
 * The session the user is in the middle of right now, for the bottom bar —
 * most recently started unfinished one, or null. Reuses `buildSteps` so the
 * bar's "current exercise" can never disagree with the session runner's.
 */
export async function getActiveSession(userId: string): Promise<ActiveSessionSummary | null> {
  const db = await getDb();
  const session = await db.query.sessions.findFirst({
    where: and(eq(schema.sessions.userId, userId), isNull(schema.sessions.finishedAt)),
    orderBy: desc(schema.sessions.startedAt),
  });
  if (!session) return null;

  const structure = await getVariationStructure(session.variationId, userId);
  if (!structure) return null;

  const rows = await db.query.setLogs.findMany({
    where: eq(schema.setLogs.sessionId, session.id),
  });

  const steps = buildSteps(
    structure.blocks.map((b) => ({ id: b.id, exercises: b.exercises })),
    structure.workout.defaultRestSeconds,
  )
    .filter((s): s is SetStep => s.kind === "set")
    .map((s) => ({
      exerciseId: s.exercise.id,
      exerciseName: s.exercise.name,
      setNumber: s.setNumber,
      rounds: s.rounds,
      blockSize: s.blockSize,
      targetLabel: formatStepTarget(s.exercise),
    }));

  return {
    sessionId: session.id,
    programId: structure.workout.programId,
    dayId: structure.workout.id,
    restEndsAtMs: session.restEndsAt ? session.restEndsAt.getTime() : null,
    startedAtMs: session.startedAt.getTime(),
    pausedAtMs: session.pausedAt ? session.pausedAt.getTime() : null,
    pausedMs: session.pausedMs,
    steps,
    loggedKeys: rows.filter((l) => !l.skipped).map((l) => `${l.exerciseId}#${l.setNumber}`),
    skippedKeys: rows.filter((l) => l.skipped).map((l) => `${l.exerciseId}#${l.setNumber}`),
  };
}

/**
 * Completion for a set of finished sessions, keyed by session id.
 *
 * A session is scored against its own week's exercise list, so every planned
 * set counts — including the ones never logged, which is what makes skipping
 * an exercise show up at all.
 */
async function completionBySession(
  sessions: { id: string; variationId: string; userId: string; startedAt: Date }[],
): Promise<Map<string, Completion>> {
  const out = new Map<string, Completion>();
  if (!sessions.length) return out;
  const db = await getDb();

  const variationIds = [...new Set(sessions.map((s) => s.variationId))];
  const exercises = await db.query.exercises.findMany({
    where: inArray(schema.exercises.variationId, variationIds),
  });

  // The session before each one, same week's cell and same person: its weights
  // are what an exercise with no target weight is measured against.
  const siblings = await db.query.sessions.findMany({
    where: inArray(schema.sessions.variationId, variationIds),
    orderBy: desc(schema.sessions.startedAt),
  });
  const previousOf = new Map<string, string>();
  for (const s of sessions) {
    const prev = siblings.find(
      (o) =>
        o.variationId === s.variationId &&
        o.userId === s.userId &&
        o.finishedAt &&
        o.startedAt < s.startedAt,
    );
    if (prev) previousOf.set(s.id, prev.id);
  }

  const wanted = [...new Set([...sessions.map((s) => s.id), ...previousOf.values()])];
  const logs = await db.query.setLogs.findMany({
    where: and(inArray(schema.setLogs.sessionId, wanted), realLogsOnly),
  });

  const exByVariation = new Map<string, Exercise[]>();
  for (const e of exercises) {
    const list = exByVariation.get(e.variationId);
    if (list) list.push(e);
    else exByVariation.set(e.variationId, [e]);
  }

  const toLog = (l: SetLog) => ({
    setNumber: l.setNumber,
    weight: l.weight,
    reps: l.reps,
    timeSeconds: l.timeSeconds,
  });

  for (const s of sessions) {
    const mine = logs.filter((l) => l.sessionId === s.id);
    const prevId = previousOf.get(s.id);
    const before = prevId ? logs.filter((l) => l.sessionId === prevId) : [];
    const items = (exByVariation.get(s.variationId) ?? []).map((e) => ({
      exercise: e as CompletionExercise,
      logs: mine.filter((l) => l.exerciseId === e.id).map(toLog),
      previous: before.filter((l) => l.exerciseId === e.id).map(toLog),
    }));
    out.set(s.id, completionOf(items));
  }
  return out;
}

export type HistoryEntry = {
  sessionId: string;
  programId: string;
  dayId: string;
  dayName: string;
  programName: string;
  weekName: string;
  startedAt: Date;
  finishedAt: Date;
  durationSeconds: number;
  setCount: number;
  repCount: number;
  volume: number;
  /** Work done against work planned, uncapped. Null when nothing was scoreable. */
  completion: number | null;
  plannedWork: number;
  actualWork: number;
  skippedSets: number;
};

/** Finished sessions across every workout, newest first — the History tab. */
export async function listRecentSessions(userId: string, limit = 60): Promise<HistoryEntry[]> {
  const db = await getDb();
  const sessions = await db.query.sessions.findMany({
    where: eq(schema.sessions.userId, userId),
    orderBy: desc(schema.sessions.startedAt),
  });
  const finished = sessions.filter((s) => s.finishedAt).slice(0, limit);
  if (!finished.length) return [];

  const dayIds = [...new Set(finished.map((s) => s.dayId))];
  const days = await db.query.days.findMany({ where: inArray(schema.days.id, dayIds) });
  const programs = await db.query.programs.findMany({
    where: inArray(schema.programs.id, [...new Set(days.map((d) => d.programId))]),
  });
  const variations = await db.query.variations.findMany({
    where: inArray(schema.variations.id, [...new Set(finished.map((s) => s.variationId))]),
  });
  const logs = await db.query.setLogs.findMany({
    where: and(inArray(schema.setLogs.sessionId, finished.map((s) => s.id)), realLogsOnly),
  });
  // Volume is only honest in kilos, so the unit has to come along.
  const unitByExercise = new Map(
    (
      await db.query.exercises.findMany({
        where: inArray(schema.exercises.id, [...new Set(logs.map((l) => l.exerciseId))]),
      })
    ).map((e) => [e.id, e.weightUnit]),
  );

  const dayById = new Map(days.map((d) => [d.id, d]));
  const programById = new Map(programs.map((p) => [p.id, p]));
  const variationById = new Map(variations.map((v) => [v.id, v]));
  const scores = await completionBySession(finished);

  return finished.map((s) => {
    const day = dayById.get(s.dayId);
    const program = day ? programById.get(day.programId) : undefined;
    const mine = logs.filter((l) => l.sessionId === s.id);
    const totals = sessionTotals(
      mine.map((l) => ({ ...l, weightUnit: unitByExercise.get(l.exerciseId) })),
    );
    return {
      sessionId: s.id,
      programId: program?.id ?? "",
      dayId: s.dayId,
      dayName: day?.name ?? "Workout",
      programName: program?.name ?? "",
      weekName: variationById.get(s.variationId)?.name ?? "",
      startedAt: s.startedAt,
      finishedAt: s.finishedAt!,
      // Paused stretches aren't workout time, and a session left open for
      // days ends at its last set, not at the Finish days later.
      durationSeconds: sessionDurationSeconds({ ...s, finishedAt: s.finishedAt! }, mine),
      setCount: totals.sets,
      repCount: totals.reps,
      volume: totals.volume,
      completion: scores.get(s.id)?.percent ?? null,
      plannedWork: scores.get(s.id)?.planned ?? 0,
      actualWork: scores.get(s.id)?.actual ?? 0,
      skippedSets: scores.get(s.id)?.skippedSets ?? 0,
    };
  });
}

export type HistoryTotals = {
  sessions: number;
  sets: number;
  reps: number;
  volume: number;
  /** Every session's work added up, then compared — not an average of averages. */
  completion: number | null;
};

/** Everything you've ever finished, for the banner on the History tab. */
export async function getHistoryTotals(userId: string): Promise<HistoryTotals> {
  const db = await getDb();
  const sessions = await db.query.sessions.findMany({
    where: eq(schema.sessions.userId, userId),
  });
  const finished = sessions.filter((s) => s.finishedAt);
  if (!finished.length) return { sessions: 0, sets: 0, reps: 0, volume: 0, completion: null };

  const logs = await db.query.setLogs.findMany({
    where: and(inArray(schema.setLogs.sessionId, finished.map((s) => s.id)), realLogsOnly),
  });
  const units = new Map(
    (
      await db.query.exercises.findMany({
        where: inArray(schema.exercises.id, [...new Set(logs.map((l) => l.exerciseId))]),
      })
    ).map((e) => [e.id, e.weightUnit]),
  );
  const totals = sessionTotals(
    logs.map((l) => ({ ...l, weightUnit: units.get(l.exerciseId) })),
  );
  const scores = await completionBySession(finished);
  let planned = 0;
  let actual = 0;
  for (const c of scores.values()) {
    planned += c.planned;
    actual += c.actual;
  }
  return { sessions: finished.length, ...totals, completion: percentOf(planned, actual) };
}
