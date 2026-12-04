import { requireUserId } from "@/auth";
import { ImportWizard } from "@/components/ImportWizard";
import { BackLink } from "@/components/BackLink";

export default async function ImportPage() {
  await requireUserId();
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 py-6">
      <BackLink href="/workouts" />
      <header className="flex items-center gap-3">
        <h1 className="page-title">Import spreadsheet</h1>
      </header>
      <ImportWizard />
    </main>
  );
}
