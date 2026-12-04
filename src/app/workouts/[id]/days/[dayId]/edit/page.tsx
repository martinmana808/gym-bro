import { notFound } from "next/navigation";
import { requireUserId } from "@/auth";
import { getDayCellVariationId, getVariationStructure, listDayVariations } from "@/db/queries";
import { deriveWeeks } from "@/lib/weeks";
import { WorkoutBuilder } from "@/components/WorkoutBuilder";
import { WeekTargetsEditor } from "@/components/WeekTargetsEditor";
import { ConfirmSubmit } from "@/components/ConfirmSubmit";
import { deleteDay } from "@/app/actions";
import { WeekTabs } from "@/components/WeekTabs";
import { BackLink } from "@/components/BackLink";

export const dynamic = "force-dynamic";

export default async function EditCellPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; dayId: string }>;
  searchParams: Promise<{ week?: string }>;
}) {
  const { id: programId, dayId } = await params;
  const { week } = await searchParams;
  const userId = await requireUserId();

  const dayVariations = await listDayVariations(dayId, userId);
  if (!dayVariations.length) notFound();
  const weeks = deriveWeeks([dayVariations.map((v) => ({ position: v.position, name: v.name }))]);
  const wanted = week != null && week !== "" ? Number(week) : undefined;
  const selectedWeek =
    wanted != null && weeks.some((w) => w.position === wanted) ? wanted : weeks[weeks.length - 1].position;

  const cellVariationId = await getDayCellVariationId(dayId, selectedWeek, userId);
  if (!cellVariationId) notFound();
  const structure = await getVariationStructure(cellVariationId, userId);
  if (!structure) notFound();
  const { workout, blocks } = structure;
  // The first week owns the exercise list; later weeks are progressions of it,
  // so they only get to move the numbers.
  const isFirstWeek = selectedWeek === weeks[0].position;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-6">
      <BackLink href={`/workouts/${programId}/days/${dayId}?week=${selectedWeek}`} />
      <header className="flex items-center gap-3">
        <div className="min-w-0">
          <h1 className="page-title">{isFirstWeek ? "Edit day" : "Edit week"}</h1>
          <p className="truncate text-sm text-ink/60">
            {workout.name} · <span className="text-ink">{weeks.find((w) => w.position === selectedWeek)?.name}</span>
          </p>
        </div>
      </header>

      <WeekTabs
        programId={programId}
        weeks={weeks}
        selectedWeek={selectedWeek}
        basePath={`/workouts/${programId}/days/${dayId}/edit`}
      />

      {isFirstWeek ? (
        <WorkoutBuilder
          variationId={cellVariationId}
          nameLabel="Day name"
          initial={{
            name: workout.name,
            defaultRestSeconds: workout.defaultRestSeconds,
            blocks: blocks.map((b) => ({
              id: b.id,
              sectionName: b.exercises[0]?.sectionName ?? null,
              exercises: b.exercises.map((e) => ({
                id: e.id,
                name: e.name,
                sets: e.sets,
                measurement: e.measurement,
                repScheme: e.repScheme,
                repsMin: e.repsMin,
                repsMax: e.repsMax,
                timeSeconds: e.timeSeconds,
                restOverrideSeconds: e.restOverrideSeconds,
                note: e.note,
                weightUnit: e.weightUnit,
                targetWeight: e.targetWeight,
              })),
            })),
          }}
        />
      ) : (
        <WeekTargetsEditor
          variationId={cellVariationId}
          blocks={blocks.map((b) => ({
            id: b.id,
            exercises: b.exercises.map((e) => ({
              id: e.id,
              name: e.name,
              sectionName: e.sectionName,
              measurement: e.measurement,
              repScheme: e.repScheme,
              sets: e.sets,
              repsMin: e.repsMin,
              repsMax: e.repsMax,
              timeSeconds: e.timeSeconds,
              weightUnit: e.weightUnit,
              targetWeight: e.targetWeight,
            })),
          }))}
        />
      )}
      {/* The day cards no longer carry a bin — deleting one lives here, with
          the rest of its structural edits. */}
      {isFirstWeek && (
        <form action={deleteDay.bind(null, dayId)} className="mt-2 text-center">
          <ConfirmSubmit
            message={`Delete "${workout.name}" and all its weeks and sessions? This cannot be undone.`}
            className="text-sm text-ink/60 transition hover:text-alert"
          >
            Delete day
          </ConfirmSubmit>
        </form>
      )}
    </main>
  );
}
