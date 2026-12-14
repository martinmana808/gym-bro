import Link from "next/link";
import { requireUserId } from "@/auth";
import { getHistoryTotals, listRecentSessions } from "@/db/queries";
import { formatClock } from "@/lib/workout";
import { CompletionTrend } from "@/components/CompletionTrend";
import { LifeDataLine } from "@/components/LifeDataLine";
import { lifeDataViews } from "@/db/lifeData";

export const dynamic = "force-dynamic";

/** Group by day so a week of training reads as a few dated blocks. */
function dayKey(d: Date) {
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

export default async function HistoryPage() {
  const userId = await requireUserId();
  const [sessions, totals] = await Promise.all([
    listRecentSessions(userId),
    getHistoryTotals(userId),
  ]);
  // Whether each session made it into Life data (none until the Mac reports in).
  const lifeData = await lifeDataViews(
    userId,
    sessions.map((s) => ({ id: s.sessionId, startedAt: s.startedAt, finishedAt: s.finishedAt })),
  );

  const groups: { label: string; entries: typeof sessions }[] = [];
  for (const s of sessions) {
    const label = dayKey(s.startedAt);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.entries.push(s);
    else groups.push({ label, entries: [s] });
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-6">
      <h1 className="page-title">History</h1>

      {totals.completion != null && (
        <section className="card p-5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="section-label">all-time completion</p>
            {/* Beating the plan is worth marking, and with one ink the mark
                is a solid pill rather than a second colour. */}
            <p
              className={`display-num shrink-0 text-4xl font-extrabold leading-none ${
                totals.completion > 100
                  ? "rounded-full bg-ink px-3 py-1 text-canvas"
                  : "text-ink"
              }`}
            >
              {totals.completion}%
            </p>
          </div>
          <p className="mt-2.5 text-sm text-ink/60">
            of everything the plan has ever asked for
          </p>
        </section>
      )}

      <CompletionTrend
        points={sessions
          .filter((s) => s.completion != null)
          .slice(0, 12)
          .reverse()
          .map((s) => ({ date: s.startedAt, percent: s.completion! }))}
      />

      {totals.sessions > 0 && (
        <section className="grid grid-cols-2 gap-3 text-center">
          <Tile label="workouts" value={totals.sessions} />
          <Tile label="sets" value={totals.sets.toLocaleString()} />
          <Tile label="reps" value={totals.reps.toLocaleString()} />
          <Tile
            label="kg lifted"
            value={totals.volume > 0 ? Math.round(totals.volume).toLocaleString() : "—"}
          />
        </section>
      )}

      {sessions.length === 0 && (
        <div className="rounded-[1.25rem] border border-dashed border-ink/25 p-10 text-center text-ink/60">
          <p className="text-2xl font-extrabold tracking-[-0.03em] text-ink">Nothing finished yet</p>
          <p className="mt-1 text-sm">Finish a workout and it shows up here.</p>
        </div>
      )}

      {groups.map((g) => (
        <section key={g.label} className="flex flex-col gap-2">
          <h2 className="section-label">
            {g.label}
          </h2>
          {g.entries.map((s) => (
            <Link
              key={s.sessionId}
              href={`/sessions/${s.sessionId}`}
              className="card card-tap p-5"
            >
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="truncate font-semibold tracking-tight">{s.dayName}</h3>
                <span className="flex shrink-0 items-baseline gap-2.5">
                  {s.completion != null && (
                    <span
                      className={`display-num text-sm font-bold ${
                        s.completion > 100
                          ? "rounded-full bg-ink px-2 py-0.5 text-canvas"
                          : "text-ink"
                      }`}
                    >
                      {s.completion}%
                    </span>
                  )}
                  <span className="display-num text-sm text-ink/60">
                    {formatClock(s.durationSeconds)}
                  </span>
                </span>
              </div>
              <p className="mt-0.5 truncate text-sm text-ink/60">
                {[s.programName, s.weekName].filter(Boolean).join(" · ")}
              </p>
              <p className="mt-1 text-xs text-ink/60">
                {s.setCount} set{s.setCount === 1 ? "" : "s"} · {s.repCount} rep
                {s.repCount === 1 ? "" : "s"}
                {s.volume > 0 && ` · ${Math.round(s.volume).toLocaleString()} kg`}
              </p>
              <LifeDataLine
                sessionId={s.sessionId}
                initial={lifeData.get(s.sessionId) ?? null}
                className="mt-1.5"
              />
            </Link>
          ))}
        </section>
      ))}
    </main>
  );
}

function Tile({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card px-3 py-3.5">
      <p className="display-num text-[1.75rem] font-extrabold leading-none text-ink">{value}</p>
      <p className="section-label mt-1.5">{label}</p>
    </div>
  );
}
