import Link from "next/link";
import { auth, signOut } from "@/auth";
import { NotificationSettings } from "@/components/NotificationSettings";
import { AlarmSettings } from "@/components/AlarmSettings";
import { BuildInfo } from "@/components/BuildInfo";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await auth();
  const user = session?.user;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-6 pt-6">
      <h1 className="page-title">Settings</h1>

      <section className="card p-4">
        <h2 className="font-semibold tracking-tight">Account</h2>
        <p className="mt-1 truncate text-sm text-ink/60">
          {user?.email ?? user?.name ?? "Not signed in"}
        </p>
        {user ? (
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/signin" });
            }}
            className="mt-3"
          >
            <button className="btn btn-ghost px-4 py-2 text-sm">
              Sign out
            </button>
          </form>
        ) : (
          <Link
            href="/signin"
            className="btn btn-primary mt-3 px-4 py-2 text-sm"
          >
            Sign in
          </Link>
        )}
      </section>

      <NotificationSettings />

      <AlarmSettings />

      <section className="card p-4">
        <h2 className="font-semibold tracking-tight">Your data</h2>
        <p className="mt-1 text-sm text-ink/60">
          Bring a plan in from a spreadsheet, or take every logged set with you.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href="/import"
            className="btn btn-ghost px-4 py-2 text-sm"
          >
            Import spreadsheet
          </Link>
          <a
            href="/api/export"
            className="btn btn-ghost px-4 py-2 text-sm"
          >
            Export CSV
          </a>
        </div>
      </section>

      <section className="card p-4">
        <h2 className="font-semibold tracking-tight">Help</h2>
        <dl className="mt-3 flex flex-col gap-3 text-sm">
          <div>
            <dt className="font-medium">Put SHARP on your home screen</dt>
            <dd className="mt-0.5 text-ink/60">
              Open the app in Safari, tap <span className="text-ink">Share ⎋</span> →{" "}
              <span className="text-ink">Add to Home Screen</span>. Notifications only work
              once it&apos;s installed.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Notifications stopped arriving</dt>
            <dd className="mt-0.5 text-ink/60">
              iOS quietly expires them every week or two. Turn the toggle above off and on again.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Weeks</dt>
            <dd className="mt-0.5 text-ink/60">
              A workout has days; each day has a version per week. The first week owns the exercise
              list — later weeks only change sets, weight and reps.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Supersets</dt>
            <dd className="mt-0.5 text-ink/60">
              Exercises grouped in one card are done back to back; rest comes after the round, not
              between them.
            </dd>
          </div>
          <div>
            <dt className="font-medium">Rest timer</dt>
            <dd className="mt-0.5 text-ink/60">
              It runs on the server, so it survives closing the app. Pausing a workout pauses it
              too.
            </dd>
          </div>
        </dl>
      </section>

      <BuildInfo />
    </main>
  );
}
