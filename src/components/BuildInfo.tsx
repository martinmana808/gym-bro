"use client";

/**
 * Which build is running, and a way to get the next one.
 *
 * A home-screen PWA has no address bar, no reload button, and — since the
 * shell doesn't scroll — no pull-to-refresh either. iOS keeps the page alive
 * for days across app switches, so a deploy can land and the phone can go on
 * showing the old one with nothing on screen to say so. That cost us a day
 * once; the build id and the Reload button are so it can't cost another.
 */
export function BuildInfo() {
  return (
    <section className="mt-10">
      <h2 className="section-label">Build</h2>
      <div className="card mt-3 flex items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="metric text-sm font-semibold">{process.env.NEXT_PUBLIC_BUILD}</p>
          <p className="metric mt-0.5 text-xs text-ink/60">{process.env.NEXT_PUBLIC_BUILT_AT}</p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn btn-quiet shrink-0 px-4 py-2 text-sm"
        >
          Reload
        </button>
      </div>
    </section>
  );
}
