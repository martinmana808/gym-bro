"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { deleteSession } from "@/app/actions";
import {
  blockLabel,
  buildSteps,
  formatReps,
  formatClock,
  formatLoggedSet,
  formatTarget,
  formatTargetWeight,
  type RunnerBlock,
  type SetEntry,
  type SetStep,
} from "@/lib/workout";
import { TapRow } from "@/components/TapRow";
import { SetGrid } from "@/components/SetGrid";
import { SetNoteField } from "@/components/SetNoteField";
import { setNotesMap, withSetNote, type SetNoteEntry } from "@/lib/setNotes";
import { useWakeLock } from "@/lib/useWakeLock";
import { audioArmed, primeAudio, restAlert } from "@/lib/restAlert";
import { seedForStep } from "@/lib/setSeed";
import {
  REPS_ROW,
  SECONDS_ROW,
  formatPick,
  planMarks,
  repsFallback,
  rowCentre,
  rowLabel,
  weightRow,
} from "@/lib/tapRow";
import {
  afterCorrection,
  firstOpen,
  nextOpen,
  openKeys,
  resumePoint,
  withSaved,
} from "@/lib/runnerNav";
import { clearRestOnServer, setSessionPaused, startRestOnServer } from "@/lib/usePush";
import { useOutbox, type OutboxStatus } from "@/lib/useOutbox";
import {
  activeSessionView,
  formatStepTarget,
  hitsTarget,
  sessionElapsedSeconds,
} from "@/lib/activeSession";
import { SESSION_WIDGET_SLOT } from "@/components/AppChrome";
import { PauseButton, SessionWidget, SetsButton } from "@/components/SessionWidget";
import { showToast } from "@/lib/toast";

export type LogEntry = SetEntry;

const logKey = (exerciseId: string, setNumber: number) => `${exerciseId}#${setNumber}`;

const isNextRedirect = (e: unknown) => !!e && typeof e === "object" && "digest" in e;

export function SessionRunner({
  sessionId,
  programId,
  workoutId,
  startedAtMs,
  restEndsAtMs,
  initialPausedAtMs,
  initialPausedMs,
  defaultRestSeconds,
  blocks,
  initialLogs,
  initialSkippedKeys,
  previousLogs,
  initialNotes,
  initialSessionNote,
}: {
  sessionId: string;
  programId: string;
  workoutId: string;
  startedAtMs: number;
  restEndsAtMs: number | null;
  initialPausedAtMs: number | null;
  initialPausedMs: number;
  defaultRestSeconds: number;
  blocks: RunnerBlock[];
  initialLogs: LogEntry[];
  /** Sets already marked "not doing this today", as exerciseId#setNumber. */
  initialSkippedKeys: string[];
  previousLogs: LogEntry[];
  /** This session's per-set notes. Never last session's: a note is about that day. */
  initialNotes: SetNoteEntry[];
  initialSessionNote: string;
}) {
  const router = useRouter();
  useWakeLock(true);
  const steps = useMemo(() => buildSteps(blocks, defaultRestSeconds), [blocks, defaultRestSeconds]);
  const setSteps = useMemo(() => steps.filter((s): s is SetStep => s.kind === "set"), [steps]);
  // buildSteps indexes blockIndex into the non-empty blocks, so match that.
  const usedBlocks = useMemo(() => blocks.filter((b) => b.exercises.length > 0), [blocks]);
  /** Every set as exerciseId#setNumber, in the order the runner walks them. */
  const order = useMemo(
    () => setSteps.map((s) => logKey(s.exercise.id, s.setNumber)),
    [setSteps],
  );

  const [logs, setLogs] = useState<Map<string, LogEntry>>(
    () => new Map(initialLogs.map((l) => [logKey(l.exerciseId, l.setNumber), l])),
  );
  // exerciseId#setNumber → that set's note.
  const [notes, setNotes] = useState<Map<string, string>>(() => setNotesMap(initialNotes));
  // The note about the whole day — cardio, an extra exercise, how it went.
  // Asked for on the way out, and it travels with the finish so a workout
  // finished with no signal keeps it.
  const [sessionNote, setSessionNote] = useState(initialSessionNote);
  const [confirming, setConfirming] = useState(false);
  const prevMap = useMemo(
    () => new Map(previousLogs.map((l) => [logKey(l.exerciseId, l.setNumber), l])),
    [previousLogs],
  );

  // Resume at the first set that is neither logged nor skipped.
  const [setIndex, setSetIndex] = useState(() => {
    const logged = new Set(initialLogs.map((l) => logKey(l.exerciseId, l.setNumber)));
    const i = firstOpen(order, logged, new Set(initialSkippedKeys));
    return i === -1 ? Math.max(0, setSteps.length - 1) : i;
  });
  // Set while he is away from the set he was working on — gone to look at or
  // correct another one from the All sets grid or ← Previous set. `returnTo`
  // is the open set he left, where saving a correction brings him back to;
  // null when he wasn't on one. Without it, saving a correction went on to
  // the next set in the list, which was usually done as well.
  const [detour, setDetour] = useState<{ returnTo: string | null } | null>(null);

  // Sets bailed on for this session, keyed exerciseId#setNumber. They stay in
  // the plan — so they still count against completion — but the runner stops
  // offering them. In a superset the two exercises interleave, so skipping one
  // has to step over its sets while leaving its partner's alone.
  //
  // Seeded from the server and written back on every change: held only in the
  // page, a skip is invisible to the widget and to where a reload resumes,
  // and the session walks you back to the exercise you turned down.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(
    () => new Set(initialSkippedKeys),
  );
  // Seeded from the server so reloading (or coming back from another page)
  // doesn't lose a running rest.
  const [resting, setResting] = useState<{ endsAt: number; total: number } | null>(() =>
    restEndsAtMs != null && restEndsAtMs > Date.now()
      ? { endsAt: restEndsAtMs, total: Math.ceil((restEndsAtMs - Date.now()) / 1000) }
      : null,
  );
  const [justDid, setJustDid] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [pausedAtMs, setPausedAtMs] = useState<number | null>(initialPausedAtMs);
  const [pausedMs, setPausedMs] = useState(initialPausedMs);
  const [pausing, setPausing] = useState(false);
  // "Dismiss" leaves the rest running — it just gets out of the way so you can
  // look around the app. The widget keeps the countdown on screen.
  const [restHidden, setRestHidden] = useState(false);
  // True once Finish has been pressed, so a finish that is still waiting for
  // signal can say so instead of silently doing nothing.
  const wantsSummary = useRef(false);

  // Every write this screen makes goes through the outbox, with signal or
  // without — see src/lib/outboxStore.ts. The page is only pulled back from the
  // server when a finish was waiting on it; doing that after every set would
  // re-render the whole thing once per rep.
  const onUploaded = useCallback(() => {
    if (wantsSummary.current) router.refresh();
  }, [router]);
  const { send, retry, status: sync } = useOutbox(onUploaded);

  const step = setSteps[setIndex];

  /** Open another set, remembering the open one he was on (the first time only). */
  const goToSet = (i: number) => {
    const current = step ? logKey(step.exercise.id, step.setNumber) : null;
    setDetour((d) => d ?? { returnTo: resumePoint(current, logs, skipped) });
    setSetIndex(i);
  };

  /**
   * Leave a set that was already done: back to the set he was working on, or
   * the first one still open, or — with nothing left — the finish screen.
   */
  const leaveCorrection = (
    nextLogs: ReadonlyMap<string, LogEntry> = logs,
    nextSkipped: ReadonlySet<string> = skipped,
  ) => {
    const i = afterCorrection(order, nextLogs, nextSkipped, detour?.returnTo ?? null);
    setDetour(null);
    if (i !== -1) setSetIndex(i);
  };

  // ---- form state, re-seeded during render whenever the current step changes
  const [weight, setWeight] = useState("");
  const [reps, setReps] = useState("");
  const [seconds, setSeconds] = useState("");
  const [seededKey, setSeededKey] = useState<string | null>(null);
  const stepKey = step ? logKey(step.exercise.id, step.setNumber) : null;
  if (step && stepKey !== seededKey) {
    setSeededKey(stepKey);
    const seed = seedForStep({
      exercise: step.exercise,
      existing: logs.get(stepKey!),
      previous: prevMap.get(stepKey!),
      lastWeightThisSession: [...logs.values()]
        .filter((l) => l.exerciseId === step.exercise.id && l.weight != null)
        .at(-1)?.weight,
    });
    setWeight(seed.weight);
    setReps(seed.reps);
    setSeconds(seed.seconds);
  }

  // ---- ticking clock (elapsed + rest countdown)
  // Starts at startedAtMs so server and client render the same first frame.
  const [now, setNow] = useState(startedAtMs);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  const restRemaining = resting ? Math.ceil((resting.endsAt - now) / 1000) : 0;
  const isResting = resting !== null && restRemaining > 0;
  /** Sets still waiting on a decision — neither logged nor skipped. */
  const pending = openKeys(order, logs, skipped);
  // Everything settled shows the finish screen — unless he has opened a set
  // to correct it, which must stay on screen until he saves it.
  const done = pending.length === 0 && !isResting && !detour;

  /** Exercises dropped outright today: every set skipped, none logged. */
  const droppedExerciseIds = (() => {
    const tally = new Map<string, { skipped: number; logged: number; total: number }>();
    for (const s of setSteps) {
      const t = tally.get(s.exercise.id) ?? { skipped: 0, logged: 0, total: 0 };
      t.total++;
      if (logs.has(logKey(s.exercise.id, s.setNumber))) t.logged++;
      else if (skipped.has(logKey(s.exercise.id, s.setNumber))) t.skipped++;
      tally.set(s.exercise.id, t);
    }
    const out = new Set<string>();
    for (const [id, t] of tally) if (t.logged === 0 && t.skipped === t.total) out.add(id);
    return out;
  })();

  // Fire the alert exactly once when the countdown crosses zero.
  const restAlertedFor = useRef<typeof resting>(null);
  useEffect(() => {
    if (resting && restRemaining <= 0 && restAlertedFor.current !== resting) {
      restAlertedFor.current = resting;
      restAlert();
      // Deferred so setState doesn't run synchronously inside the effect body.
      const id = setTimeout(() => setResting(null), 0);
      return () => clearTimeout(id);
    }
  }, [resting, restRemaining]);

  // The server also holds a copy of this timer so a backgrounded phone still
  // gets buzzed (iOS freezes our JS). If we're still on screen as it runs out,
  // drop the push a moment early — the in-app beep is about to cover it.
  //
  // Only when the beep can genuinely sound, though: iOS interrupts the audio
  // context on screen lock, and cancelling the push on the strength of a beep
  // that then stays silent is how a rest alarm goes missing entirely.
  const pushDroppedFor = useRef<typeof resting>(null);
  useEffect(() => {
    if (
      resting &&
      restRemaining <= 2 &&
      pushDroppedFor.current !== resting &&
      document.visibilityState === "visible" &&
      audioArmed()
    ) {
      pushDroppedFor.current = resting;
      void clearRestOnServer(sessionId);
    }
  }, [resting, restRemaining, sessionId]);

  const startRest = useCallback(
    (seconds: number, nextExercise: string | null) => {
      setResting({ endsAt: Date.now() + seconds * 1000, total: seconds });
      setRestHidden(false);
      void startRestOnServer({ seconds, nextExercise, sessionId });
    },
    [sessionId],
  );

  const stopRest = () => {
    setResting(null);
    void clearRestOnServer(sessionId);
  };

  /** Record skips locally and on the server, then move to the next live set. */
  const applySkip = (sets: { exerciseId: string; setNumber: number }[]) => {
    if (!sets.length) return;
    const dropped = new Set(skipped);
    for (const s of sets) dropped.add(logKey(s.exerciseId, s.setNumber));
    setSkipped(dropped);
    send({ kind: "skip", sessionId, sets });
    setDetour(null);
    const i = nextOpen(order, logs, dropped, setIndex);
    if (i !== -1) setSetIndex(i);
  };

  /** Not doing this set — move on and leave it unlogged. */
  const skipSet = () => {
    if (!step) return;
    // Already logged? There's nothing to skip; go back to where he was.
    if (logs.has(logKey(step.exercise.id, step.setNumber))) {
      leaveCorrection();
      return;
    }
    applySkip([{ exerciseId: step.exercise.id, setNumber: step.setNumber }]);
  };

  /** Not doing this exercise at all today — drop its remaining sets. */
  const skipExercise = () => {
    if (!step) return;
    // Only the sets still outstanding: skipping out of an exercise means "no
    // more of this today", not "bin the sets I already did".
    applySkip(
      setSteps
        .filter(
          (s) =>
            s.exercise.id === step.exercise.id && !logs.has(logKey(s.exercise.id, s.setNumber)),
        )
        .map((s) => ({ exerciseId: s.exercise.id, setNumber: s.setNumber })),
    );
  };

  const undoSkips = () => {
    setSkipped(new Set());
    send({ kind: "unskip", sessionId });
  };

  const submitSet = (over?: { reps?: number; ok?: boolean }) => {
    primeAudio();
    if (!step) return;
    const isTime = step.exercise.measurement === "time";
    const repsValue = over?.reps ?? (reps === "" ? null : Number(reps));
    const entry: LogEntry = {
      exerciseId: step.exercise.id,
      setNumber: step.setNumber,
      weight: weight === "" ? null : Number(weight),
      reps: isTime ? null : repsValue,
      timeSeconds: isTime && seconds !== "" ? Number(seconds) : null,
      hitTarget: false,
    };
    // The form is pre-filled with the target, so logging it unchanged is what
    // the old OK button used to mean — mark it rather than asking.
    entry.hitTarget = hitsTarget(step.exercise, entry);
    // Recorded on the phone first, uploaded behind us. The set is never held
    // up by the network: a gym with no signal used to stop the workout here.
    send({ kind: "log", sessionId, ...entry, hitTarget: entry.hitTarget ?? false });
    const key = logKey(entry.exerciseId, entry.setNumber);
    const saved = withSaved(logs, skipped, key, entry);
    setLogs((m) => new Map(m).set(key, entry));
    if (skipped.has(key)) setSkipped(saved.skipped);

    // Correcting a set already done: no rest — that set's rest was had long
    // ago — and back to the set he was on, not on to the next one in the list.
    if (saved.correction) {
      leaveCorrection(saved.logged, saved.skipped);
      showToast("Set updated");
      return;
    }
    setDetour(null);

    // Rest if the step right after this one (in the full step list) is a rest.
    const flatIndex = steps.indexOf(step);
    const next = steps[flatIndex + 1];
    const upcoming = nextOpen(order, saved.logged, saved.skipped, setIndex);
    if (next?.kind === "rest") {
      setJustDid(`${step.exercise.name} · ${formatLoggedSet(entry, step.exercise.weightUnit)}`);
      startRest(next.seconds, upcoming === -1 ? null : setSteps[upcoming].exercise.name);
    }
    if (upcoming !== -1) setSetIndex(upcoming);
  };

  // Finishing is a screen, not a browser confirm: it is the one moment he is
  // asked for the note about the whole session, and it still has to say how
  // many sets are unfinished. Skipped sets are a decision already made, so
  // they don't count as unfinished business — only sets not got to yet do.
  const finish = () => setConfirming(true);

  const confirmFinish = (note: string) => {
    setConfirming(false);
    setSessionNote(note);
    setFinishing(true);
    void clearRestOnServer(sessionId);
    wantsSummary.current = true;
    // The time the workout actually ended, not the time it reaches the server:
    // one finished in a basement may not upload until the drive home.
    send({ kind: "finish", sessionId, finishedAtMs: Date.now(), note });
  };

  const discard = async () => {
    if (!confirm("Discard this session? Its logged sets will be deleted.")) return;
    setDiscarding(true);
    void clearRestOnServer(sessionId);
    try {
      await deleteSession(sessionId); // redirects back to the workout page
    } catch (e) {
      if (isNextRedirect(e)) return;
      setError("Could not discard the session — try again.");
      setDiscarding(false);
    }
  };

  const paused = pausedAtMs != null;
  const elapsed = formatClock(sessionElapsedSeconds({ startedAtMs, pausedAtMs, pausedMs }, now));

  // Same shape the other pages render, but fed from live local state so it
  // updates the instant a set is logged rather than after a refetch.
  const widgetView = activeSessionView(
    {
      restEndsAtMs: resting?.endsAt ?? null,
      startedAtMs,
      pausedAtMs,
      pausedMs,
      steps: setSteps.map((s) => ({
        exerciseId: s.exercise.id,
        exerciseName: s.exercise.name,
        setNumber: s.setNumber,
        rounds: s.rounds,
        blockSize: s.blockSize,
        targetLabel: formatStepTarget(s.exercise),
      })),
      loggedKeys: [...logs.keys()],
      skippedKeys: [...skipped],
    },
    now,
  );

  const togglePause = async () => {
    setPausing(true);
    const next = !paused;
    // Optimistic: the clock should stop the instant you tap.
    if (next) {
      setPausedAtMs(Date.now());
      setResting((r) => r); // keep whatever rest we had; the server shifts its end
    }
    const res = await setSessionPaused(sessionId, next);
    if (res) {
      if (res.paused) {
        setPausedAtMs((cur) => cur ?? Date.now());
      } else {
        // Server shifted rest_ends_at forward by however long we were paused.
        setPausedMs((ms) => ms + (pausedAtMs ? Date.now() - pausedAtMs : 0));
        setPausedAtMs(null);
        if (res.restEndsAtMs && res.restEndsAtMs > Date.now()) {
          const secs = Math.ceil((res.restEndsAtMs - Date.now()) / 1000);
          setResting({ endsAt: res.restEndsAtMs, total: resting?.total ?? secs });
          // Re-arm the push that pausing dropped.
          void startRestOnServer({
            seconds: secs,
            nextExercise: step?.exercise.name ?? null,
            sessionId,
          });
        } else {
          setResting(null);
        }
      }
    } else {
      setPausedAtMs(paused ? pausedAtMs : null); // request failed — put it back
      setError("Could not " + (next ? "pause" : "resume") + " — try again.");
    }
    setPausing(false);
  };
  const prev = step ? prevMap.get(logKey(step.exercise.id, step.setNumber)) : undefined;
  // Coming back to a set you've already done should read as done, not pending.
  const logged = stepKey ? logs.get(stepKey) : undefined;
  const alreadyLogged = Boolean(logged);

  return (
    <>
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 pb-6 pt-4">
        <div className="flex items-center gap-3 pb-2">
          <Link
            href={`/workouts/${programId}/days/${workoutId}`}
            aria-label="Leave session — your progress is saved"
            title="Leave session — your progress is saved"
            className="btn btn-ghost size-10 shrink-0 rounded-full text-lg"
          >
            ←
          </Link>
          {/* The widget below has no room for these, but they're worth keeping. */}
          <p className="flex-1 text-sm text-ink/60">
            <span className="display-num">{elapsed}</span>
            {paused && <span className="text-ink/60"> · paused</span>} · {logs.size}/
            {setSteps.length} sets
            {skipped.size > 0 && (
              <>
                {" · "}
                {/* Up here rather than beside the skip buttons, which sit
                    under the widget — you'd never see it. */}
                <button
                  onClick={undoSkips}
                  className="underline decoration-dotted underline-offset-2 transition hover:text-ink"
                >
                  {skipped.size} skipped · undo
                </button>
              </>
            )}
          </p>
          {/* Gone once pressed: the screen underneath says where the workout
              got to, and a pill still reading "Finishing…" next to "Saved on
              your phone" just contradicts it. */}
          {!finishing && (
            <button
              onClick={finish}
              disabled={discarding}
              className="btn btn-ghost shrink-0 rounded-full px-3 py-1.5 text-xs uppercase tracking-wider hover:!border-alert hover:!text-alert"
            >
              Finish
            </button>
          )}
        </div>
      {finishing ? (
        <FinishingScreen sync={sync} elapsed={elapsed} onRetry={retry} />
      ) : showGrid ? (
        /* A view, not an overlay. As an overlay it had to re-derive the height
           of the chrome it was covering; here the shell holds it for us. */
        <div className="flex flex-1 flex-col gap-5 pt-4">
          <header className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold tracking-[-0.03em]">All sets</h2>
            <button
              onClick={() => setShowGrid(false)}
              aria-label="Back to the current set"
              className="grid size-10 place-items-center rounded-full bg-ink/12 text-ink transition active:scale-95"
            >
              ✕
            </button>
          </header>
          <SetGrid
            blocks={blocks}
            entries={[...logs.values()]}
            skippedKeys={skipped}
            noteKeys={notes}
            activeKey={stepKey}
            onCellTap={(exerciseId, setNumber) => {
              const i = setSteps.findIndex(
                (s) => s.exercise.id === exerciseId && s.setNumber === setNumber,
              );
              if (i !== -1) {
                goToSet(i);
                stopRest();
              }
              setShowGrid(false);
            }}
          />
        </div>
      ) : confirming ? (
        <FinishConfirm
          elapsed={elapsed}
          loggedSets={setSteps.length - pending.length}
          totalSets={setSteps.length}
          pendingSets={pending.length}
          initial={sessionNote}
          onCancel={() => setConfirming(false)}
          onConfirm={confirmFinish}
        />
      ) : isResting && resting && !restHidden ? (
        <RestScreen
          remaining={restRemaining}
          total={resting.total}
          onExtend={() => {
            setResting((r) => r && { ...r, endsAt: r.endsAt + 30_000 });
            // Re-arm the server timer so the push slides with the countdown.
            void startRestOnServer({
              seconds: Math.max(1, restRemaining) + 30,
              nextExercise: step?.exercise.name ?? null,
              sessionId,
            });
          }}
          onSkip={stopRest}
          onDismiss={() => setRestHidden(true)}
          nextUp={step ? step.exercise.name : null}
          nextTarget={step ? formatStepTarget(step.exercise) : null}
          rundown={
            step ? (
              <BlockRundown
                block={usedBlocks[step.blockIndex]}
                currentId={step.exercise.id}
                skippedIds={droppedExerciseIds}
              />
            ) : null
          }
          justDid={justDid}
        />
      ) : done ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
          <h2 className="hero">
            {skipped.size > 0 ? "Nothing left" : "All sets logged"}
          </h2>
          <p className="text-ink/60">
            {skipped.size > 0 && (
              <>
                {skipped.size} set{skipped.size === 1 ? "" : "s"} skipped.{" "}
              </>
            )}
            Hit <span className="font-medium text-ink">Finish</span> to stamp your workout
            time.
          </p>
          <button
            onClick={finish}
            disabled={finishing || discarding}
            className="btn btn-primary mt-2 px-10 py-4 text-lg"
          >
            {finishing ? "Finishing…" : "Finish workout"}
          </button>
        </div>
      ) : step ? (
        <div className="flex flex-1 flex-col gap-5 pt-6">
          <div className="card p-4">
            <p className="section-label !text-ink/60">
              {step.blockSize > 1
                ? `${blockLabel(step.blockSize)} ${step.posInRound}/${step.blockSize} · Round ${step.round}/${step.rounds}`
                : `Set ${step.round}/${step.rounds}`}
            </p>
            <div className="mt-2 flex items-start gap-2">
              <h2 className="page-title flex-1">{step.exercise.name}</h2>
              {alreadyLogged && (
                <span className="mt-1.5 shrink-0 rounded-full bg-ink/12 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink">
                  ✓ Done
                </span>
              )}
            </div>
            {step.exercise.note && (
              <p className="mt-1 text-sm text-ink/60">{step.exercise.note}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <span className="metric rounded-full bg-ink/6 px-3 py-1 text-ink">
                {formatTarget(step.exercise)}
                {step.exercise.targetWeight != null ? ` · ${formatTargetWeight(step.exercise)}` : ""}
              </span>
              {alreadyLogged && logged && (
                <span className="rounded-full bg-ink/6 px-3 py-1 metric text-ink">
                  Logged {formatLoggedSet(logged, step.exercise.weightUnit)}
                </span>
              )}
              {prev && (
                <span className="metric rounded-full bg-ink/6 px-3 py-1 text-ink/60">
                  last {formatLoggedSet(prev, step.exercise.weightUnit)}
                </span>
              )}
            </div>
            <BlockRundown
              block={usedBlocks[step.blockIndex]}
              currentId={step.exercise.id}
              skippedIds={droppedExerciseIds}
            />

            <SetNoteField
              key={stepKey}
              className="mt-3"
              setNumber={step.setNumber}
              initial={notes.get(stepKey!) ?? ""}
              onSave={(value) => {
                const { id: exerciseId } = step.exercise;
                const { setNumber } = step;
                setNotes((m) => withSetNote(m, exerciseId, setNumber, value));
                // Through the outbox like a set, so a note typed with no
                // signal is kept and uploaded later.
                send({ kind: "note", sessionId, exerciseId, setNumber, note: value });
              }}
            />
          </div>

          {(() => {
            const ex = step.exercise;
            const unit = ex.weightUnit;
            const weightLabel = unit === "bricks" ? "Weight (bricks)" : "Weight (kg)";
            // A row of numbers to tap, the set's target (or what was logged,
            // when correcting it) in the middle and already picked. Keyed by
            // the set, so each set opens on its own number.
            const repsCentre = rowCentre(
              reps,
              repsFallback(
                [...logs.values()]
                  .filter(
                    (l) =>
                      l.exerciseId === ex.id && l.setNumber !== step.setNumber && l.reps != null,
                  )
                  .at(-1)?.reps,
              ),
            );
            return (
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <span className="field-label">{weightLabel}</span>
                  <TapRow
                    key={`w-${stepKey}`}
                    label={weightLabel}
                    row={weightRow(unit)}
                    value={weight}
                    centre={weight}
                    marks={planMarks(ex, "weight")}
                    format={(v) => rowLabel(v, "weight")}
                    onChange={setWeight}
                  />
                </div>
                {ex.measurement === "reps" ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="field-label">
                      Reps
                      {ex.repScheme === "failure" && <span> · to failure</span>}
                    </span>
                    <TapRow
                      key={`r-${stepKey}`}
                      label="Reps"
                      row={REPS_ROW}
                      value={reps}
                      centre={repsCentre}
                      marks={planMarks(ex, "reps")}
                      onChange={setReps}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <span className="field-label">Time</span>
                    <TapRow
                      key={`s-${stepKey}`}
                      label="Time"
                      row={SECONDS_ROW}
                      value={seconds}
                      centre={rowCentre(seconds, "30")}
                      marks={planMarks(ex, "seconds")}
                      format={(v) => rowLabel(v, "seconds")}
                      onChange={setSeconds}
                    />
                  </div>
                )}
              </div>
            );
          })()}

          {error && <p className="text-sm text-alert">{error}</p>}
          <SyncLine sync={sync} onRetry={retry} />

          {(() => {
            // The picked numbers can be scrolled out of sight, so the button
            // says what it will save. With no count picked yet (a set to
            // failure never logged before) it waits for one: a guessed
            // number would go into Life data as if he had done it.
            const pick = formatPick({
              weight,
              reps,
              seconds,
              unit: step.exercise.weightUnit,
              isTime: step.exercise.measurement === "time",
            });
            return (
              <button
                onClick={() => submitSet()}
                disabled={discarding || pick === ""}
                className="btn btn-primary w-full py-4 text-lg"
              >
                {pick === "" ? (
                  step.exercise.measurement === "time" ? "Tap the time" : "Tap your reps"
                ) : (
                  <span>
                    {alreadyLogged ? "Update set" : "Log set"} ·{" "}
                    <span className="metric">{pick}</span>
                  </span>
                )}
              </button>
            );
          })()}

          {/* Skipping is a decision, not a navigation accident — so it gets
              real buttons. An unlogged set counts as zero against the
              session's completion, which is the point. */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={skipSet}
              className="btn btn-ghost py-2.5 text-sm"
            >
              Skip set
            </button>
            <button
              onClick={skipExercise}
              className="btn btn-ghost py-2.5 text-sm"
            >
              Skip exercise
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 text-sm text-ink/60">
            <button
              onClick={() => goToSet(Math.max(0, setIndex - 1))}
              disabled={setIndex === 0}
              className="rounded-full px-2 py-1 transition hover:text-ink disabled:opacity-30"
            >
              ← Previous set
            </button>
          </div>

          <button
            onClick={discard}
            disabled={discarding || finishing}
            className="mx-auto mt-auto pt-4 text-xs text-ink/60 transition hover:text-alert disabled:opacity-50"
          >
            {discarding ? "Discarding…" : "Discard session"}
          </button>
        </div>
      ) : (
        <p className="pt-10 text-center text-ink/60">This workout has no exercises yet.</p>
      )}

      </div>

      {/* The same widget every other page shows, so nothing jumps when you
          move in and out of the session — only the controls differ. It goes
          into the chrome's own slot so it stacks on the tab bar instead of
          floating above it and risking an overlap. */}
      <ChromeWidgetSlot>
        <SessionWidget
          view={widgetView}
          trailing={
            <span className="flex shrink-0 items-center gap-1.5">
              <SetsButton open={showGrid} onClick={() => setShowGrid((v) => !v)} />
              <PauseButton paused={paused} onClick={togglePause} disabled={pausing || finishing} />
            </span>
          }
        />
      </ChromeWidgetSlot>
    </>
  );
}

/** Renders into the bottom chrome, once it exists in the DOM. */
function ChromeWidgetSlot({ children }: { children: React.ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // The slot is a DOM node owned by the layout, so it only exists once that
  // has committed — there is nothing to read at render time.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setSlot(document.getElementById(SESSION_WIDGET_SLOT)), []);
  return slot ? createPortal(children, slot) : null;
}

/**
 * What the phone is still holding. Silent when there's nothing to say — which,
 * with signal, is always: the queue drains before this would ever appear.
 */
function SyncLine({ sync, onRetry }: { sync: OutboxStatus; onRetry: () => void }) {
  const total = sync.pending.sets + sync.pending.other;
  const anyPending = total > 0;
  // Connected, a set is up in well under a second. Holding the line back a beat
  // stops it flashing on every single tap. Keyed on "is anything pending" and
  // not on the count, so logging quickly doesn't keep restarting the wait.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!anyPending) return;
    const id = setTimeout(() => setWaited(true), 1200);
    // Reset on the way out, so the next spell of no signal waits its beat too.
    return () => {
      clearTimeout(id);
      setWaited(false);
    };
  }, [anyPending]);

  if (sync.problem) {
    return (
      <p className="text-sm text-alert">
        {sync.problem}{" "}
        <button
          onClick={onRetry}
          className="underline decoration-dotted underline-offset-2 hover:text-alert"
        >
          Try again
        </button>
      </p>
    );
  }
  if (!anyPending) {
    return sync.justSaved ? <p className="text-sm text-ink">Saved</p> : null;
  }
  if (!waited && !sync.stuck) return null;

  const { sets } = sync.pending;
  const what = sets > 0 ? `${sets} set${sets === 1 ? "" : "s"}` : "Changes";
  return (
    <p className={`text-sm ${sync.stuck ? "text-ink" : "text-ink/60"}`}>
      {sync.stuck
        ? `Can't reach the server — ${what.toLowerCase()} still on your phone. Still trying.`
        : `${what} waiting to upload`}
    </p>
  );
}

/**
 * Between pressing Finish and the server knowing about it. With signal that's a
 * blink and the summary replaces it. Without, this is where the workout ends:
 * it says the work is safe and that the app can be closed, because the
 * alternative — a spinner that never resolves — reads as lost data.
 */
function FinishingScreen({
  sync,
  elapsed,
  onRetry,
}: {
  sync: OutboxStatus;
  elapsed: string;
  onRetry: () => void;
}) {
  const waiting = sync.pending.sets + sync.pending.other > 0;
  if (!waiting) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <h2 className="hero">Finishing…</h2>
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
      <h2 className="hero">Saved</h2>
      <p className="max-w-xs text-ink/60">
        On your phone.{" "}
        Workout done — <span className="display-num">{elapsed}</span>. It uploads on its own
        as soon as you have signal, so you can close the app.
      </p>
      <SyncLine sync={sync} onRetry={onRetry} />
    </div>
  );
}

/**
 * The way out of a workout: what it came to, and the one place to say what the
 * numbers can't — "20min cardio", "two extra chest exercises". The note is
 * optional and the button says Finish either way, so it never stands between
 * him and the end of the session.
 */
function FinishConfirm({
  elapsed,
  loggedSets,
  totalSets,
  pendingSets,
  initial,
  onCancel,
  onConfirm,
}: {
  elapsed: string;
  loggedSets: number;
  totalSets: number;
  pendingSets: number;
  initial: string;
  onCancel: () => void;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState(initial);
  return (
    <div className="flex flex-1 flex-col justify-center gap-6 py-6">
      <div className="text-center">
        <h2 className="page-title">Finish workout?</h2>
        <p className="metric mt-2 text-ink/60">
          {loggedSets} of {totalSets} sets · {elapsed}
        </p>
        {pendingSets > 0 && (
          <p className="mt-2 text-sm text-ink">
            {pendingSets} set{pendingSets === 1 ? "" : "s"} still to go.
          </p>
        )}
      </div>

      <label className="flex flex-col gap-2">
        <span className="section-label !text-ink/60">Anything else today?</span>
        <textarea
          autoFocus
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="20min cardio, two extra chest exercises…"
          className="field w-full resize-none px-3.5 py-2.5 text-sm"
        />
      </label>

      <div className="flex flex-col gap-3">
        <button
          onClick={() => onConfirm(note)}
          className="btn btn-primary px-10 py-4 text-lg"
        >
          Finish workout
        </button>
        <button
          onClick={onCancel}
          className="btn btn-ghost px-6 py-3 text-sm uppercase tracking-wider"
        >
          Keep going
        </button>
      </div>
    </div>
  );
}

function RestScreen({
  remaining,
  total,
  onExtend,
  onSkip,
  onDismiss,
  nextUp,
  nextTarget,
  rundown,
  justDid,
}: {
  remaining: number;
  total: number;
  onExtend: () => void;
  onSkip: () => void;
  onDismiss: () => void;
  nextUp: string | null;
  /** The load for the next set, so you can set the machine up while resting. */
  nextTarget: string | null;
  rundown: React.ReactNode;
  justDid: string | null;
}) {
  const pct = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.25em] text-ink">Rest</p>
      {justDid && (
        <p className="-mb-2 text-sm text-ink/60">
          Just did <span className="font-semibold text-ink">{justDid}</span>
        </p>
      )}
      <div
        className="grid size-52 place-items-center rounded-full"
        style={{
          background: `conic-gradient(var(--color-ink) ${pct * 360}deg, color-mix(in srgb, var(--color-ink) 12%, transparent) 0deg)`,
        }}
      >
        <div className="grid size-[11.5rem] place-items-center rounded-full bg-canvas">
          <span className="hero">{formatClock(remaining)}</span>
        </div>
      </div>
      {nextUp && (
        <div className="w-full">
          <p className="text-ink/60">
            Next up: <span className="font-medium text-ink">{nextUp}</span>
          </p>
          {/* The load, so you can load the bar before the timer runs out. */}
          {nextTarget && (
            <p className="mt-1 text-lg font-semibold metric text-ink">{nextTarget}</p>
          )}
          <div className="mt-3 text-left">{rundown}</div>
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        <button
          onClick={onExtend}
          className="btn btn-ghost px-6 py-3.5"
        >
          +30s
        </button>
        <button
          onClick={onSkip}
          className="btn btn-primary px-6 py-3.5"
        >
          Skip rest
        </button>
      </div>
      {/* Leaves the clock running — it carries on in the bottom widget. */}
      <button
        onClick={onDismiss}
        className="text-sm text-ink/60 underline underline-offset-4 transition hover:text-ink"
      >
        Dismiss — keep the timer running
      </button>
    </div>
  );
}

/**
 * What a superset is made of, with the current exercise highlighted. Shown on
 * the set screen and while resting: knowing the pair up front is the
 * difference between preparing for it and discovering it.
 */
function BlockRundown({
  block,
  currentId,
  skippedIds,
}: {
  block: RunnerBlock | undefined;
  currentId: string;
  /** Partners dropped for today — struck through rather than silently listed. */
  skippedIds?: ReadonlySet<string>;
}) {
  if (!block || block.exercises.length < 2) return null;
  return (
    <div className="mt-3 well p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink/60">
        {blockLabel(block.exercises.length)} · back to back
      </p>
      <ul className="mt-1.5 flex flex-col gap-1">
        {block.exercises.map((e, i) => {
          const isCurrent = e.id === currentId;
          const isSkipped = skippedIds?.has(e.id) ?? false;
          return (
            <li
              key={e.id}
              className={`flex items-baseline justify-between gap-3 text-sm ${
                isSkipped
                  ? "text-ink/60 line-through"
                  : isCurrent
                    ? "font-semibold text-ink"
                    : "text-ink/60"
              }`}
            >
              <span className="truncate">
                {i + 1}. {e.name}
              </span>
              <span className="shrink-0 metric">
                {isSkipped
                  ? "skipped"
                  : `${e.targetWeight != null ? `${formatTargetWeight(e)} · ` : ""}${formatReps(e)}`}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
