import { requireUserId } from "@/auth";
import { WorkoutBuilder } from "@/components/WorkoutBuilder";
import { BackLink } from "@/components/BackLink";

export default async function NewWorkoutPage() {
  await requireUserId();
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 py-6">
      <BackLink href="/workouts" />
      <header className="flex items-center gap-3">
        <h1 className="page-title">New workout</h1>
      </header>
      <WorkoutBuilder />
    </main>
  );
}
