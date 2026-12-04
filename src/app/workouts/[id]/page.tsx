import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserId } from "@/auth";
import { getProgramHub } from "@/db/queries";
import { deleteProgram } from "@/app/actions";
import { WeekTabs } from "@/components/WeekTabs";
import { DaysList } from "@/components/DaysList";
import { HubActions } from "@/components/HubActions";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { BackLink } from "@/components/BackLink";

export const dynamic = "force-dynamic";

export default async function WorkoutHubPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ week?: string }>;
}) {
  const { id } = await params;
  const { week } = await searchParams;
  const userId = await requireUserId();
  const weekParam = week != null && week !== "" ? Number(week) : undefined;
  const hub = await getProgramHub(id, userId, Number.isFinite(weekParam) ? weekParam : undefined);
  if (!hub) notFound();

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-6">
      <BackLink href="/workouts" />
      <header className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="page-title truncate">{hub.program.name}</h1>
        </div>
        <HubActions programId={hub.program.id} name={hub.program.name} />
      </header>

      <WeekTabs
        programId={hub.program.id}
        weeks={hub.weeks}
        selectedWeek={hub.selectedWeek}
        basePath={`/workouts/${hub.program.id}`}
      />

      <DaysList
        programId={hub.program.id}
        selectedWeek={hub.selectedWeek}
        days={hub.days}
        lastDoneDayId={hub.lastDoneDayId}
      />

      <Link
        href={`/workouts/${hub.program.id}/sheet`}
        className="card card-tap px-4 py-3 text-center text-sm font-medium text-ink"
      >
        📊 Spreadsheet view — all weeks &amp; sessions
      </Link>

      <form action={deleteProgram.bind(null, hub.program.id)} className="mt-2 text-center">
        <ConfirmSubmit
          message={`Delete the whole "${hub.program.name}" workout — every day, week and session? This cannot be undone.`}
          className="text-sm text-ink/60 transition hover:text-alert"
        >
          Delete workout
        </ConfirmSubmit>
      </form>
    </main>
  );
}
