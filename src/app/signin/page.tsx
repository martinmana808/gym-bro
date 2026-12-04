import { redirect } from "next/navigation";
import { auth, hasDevLogin, hasGoogle, signIn } from "@/auth";

export default async function SignInPage() {
  const session = await auth();
  if (session?.user) redirect("/workouts");

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-10 px-6">
      <div className="text-center">
        <h1 className="hero">SHARP</h1>
        <p className="section-label mt-4">Your workout routine, tracked set by set</p>
      </div>

      <div className="flex w-full flex-col gap-3">
        {hasGoogle && (
          <form
            action={async () => {
              "use server";
              await signIn("google", { redirectTo: "/workouts" });
            }}
          >
            <button className="btn btn-primary w-full py-3.5">
              Continue with Google
            </button>
          </form>
        )}
        {hasDevLogin && (
          <form
            action={async () => {
              "use server";
              await signIn("dev", { redirectTo: "/workouts" });
            }}
          >
            <button className="btn btn-ghost w-full py-3.5">
              Dev login (local only)
            </button>
          </form>
        )}
        {!hasGoogle && !hasDevLogin && (
          <p className="text-center text-sm text-ink/60">
            No sign-in method is configured. Set AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET.
          </p>
        )}
      </div>
    </main>
  );
}
