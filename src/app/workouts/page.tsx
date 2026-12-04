import Link from "next/link";
import { requireUserId } from "@/auth";
import { listPrograms } from "@/db/queries";

export const dynamic = "force-dynamic";

export default async function WorkoutsPage() {
  const userId = await requireUserId();
  const workouts = await listPrograms(userId);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-6 pt-6">
      {/* The tab bar already says where we are, so the page just needs a title. */}
      <h1 className="page-title">Workouts</h1>

      {workouts.length === 0 && (
        <div className="rounded-[1.25rem] border border-dashed border-ink/25 px-6 py-12 text-center">
          <p className="font-semibold text-ink">No workouts yet</p>
          <p className="mt-1 text-sm text-ink/60">Days, weeks, exercises — start with one.</p>
        </div>
      )}

      {workouts.map((w) => (
        <div key={w.id} className="card card-tap overflow-hidden">
          {/* The card is the link — a full-width green "Open" on every row
              would make the list a wall of green and say nothing extra. */}
          <Link
            href={`/workouts/${w.id}`}
            className="flex items-center gap-3 px-4 py-4"
          >
            <span className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold tracking-tight">{w.name}</h2>
            <p className="mt-0.5 text-sm text-ink/60">
              <span className="metric">{w.dayCount}</span> day{w.dayCount === 1 ? "" : "s"}
              {w.lastFinishedAt && (
                <>
                  {" · last done "}
                  <span className="metric">
                    {w.lastFinishedAt.toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                </>
              )}
            </p>
            </span>
            <span className="shrink-0 text-lg text-ink/60">›</span>
          </Link>
          {/* Only a live session earns a button here. */}
          {w.unfinishedSessionId && (
            <div className="px-4 pb-4">
              <Link
                href={`/sessions/${w.unfinishedSessionId}`}
                className="btn btn-primary w-full py-2.5"
              >
                Resume session
              </Link>
            </div>
          )}
        </div>
      ))}

      <Link
        href="/workouts/new"
        className="btn w-full border border-dashed border-ink/25 py-3.5 text-sm text-ink/60 transition hover:border-ink hover:text-ink"
      >
        + New workout
      </Link>
    </main>
  );
}
