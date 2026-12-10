"use client";

import { useEffect, useState } from "react";

/**
 * Which build is running, and what the shell actually measures on this device.
 *
 * Both halves exist because of the same blind spot: a home-screen PWA has no
 * address bar, no reload button, and — since the shell doesn't scroll — no
 * pull-to-refresh either. iOS keeps the page alive for days across app
 * switches, so a deploy can land and the phone can go on showing the old one
 * with nothing to say so. The Reload button is the way out.
 *
 * The measurements are here while the tab bar's bottom spacing is being
 * chased. They come from the device rather than from a calculation, which is
 * the part that has been missing: `gap` is how far the bar's bottom edge sits
 * above the bottom of the viewport, and it should be 0.
 */

type Measured = {
  screen: string;
  viewport: number;
  dpr: number;
  insetTop: number;
  insetBottom: number;
  barHeight: number;
  barPadding: number;
  gapBelow: number;
};

/** Ask the browser what an inset actually resolves to, rather than assuming. */
function readInset(side: "top" | "bottom"): number {
  const probe = document.createElement("div");
  probe.style.cssText = `position:fixed;left:-9999px;top:0;width:1px;height:env(safe-area-inset-${side});`;
  document.body.appendChild(probe);
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return Math.round(h);
}

export function BuildInfo() {
  const [m, setM] = useState<Measured | null>(null);
  // Formatted after mount: the server's timezone isn't the phone's, and a
  // date rendered on both sides is a hydration mismatch waiting to happen.
  const [builtAt, setBuiltAt] = useState<string | null>(null);

  useEffect(() => {
    const stamp = process.env.NEXT_PUBLIC_BUILT_AT;
    setBuiltAt(stamp ? new Date(stamp).toLocaleString() : "unknown");

    const read = () => {
      const bar = document.querySelector("nav");
      const rect = bar?.getBoundingClientRect();
      const style = bar ? getComputedStyle(bar) : null;
      setM({
        screen: `${window.screen.width}×${window.screen.height}`,
        viewport: Math.round(window.innerHeight),
        dpr: window.devicePixelRatio,
        insetTop: readInset("top"),
        insetBottom: readInset("bottom"),
        barHeight: rect ? Math.round(rect.height) : 0,
        barPadding: style ? Math.round(parseFloat(style.paddingBottom)) : 0,
        gapBelow: rect ? Math.round(window.innerHeight - rect.bottom) : 0,
      });
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);

  return (
    <section className="mt-10">
      <h2 className="section-label">Build</h2>
      <div className="card mt-3 flex items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="metric text-sm font-semibold">{process.env.NEXT_PUBLIC_BUILD}</p>
          <p className="metric mt-0.5 text-xs text-ink/60">{builtAt ?? "\u00a0"}</p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="btn btn-quiet shrink-0 px-4 py-2 text-sm"
        >
          Reload
        </button>
      </div>

      {m && (
        <p className="metric mt-2 text-xs leading-relaxed text-ink/60">
          screen {m.screen} · viewport {m.viewport} · dpr {m.dpr}
          <br />
          insets {m.insetTop}/{m.insetBottom} · bar {m.barHeight} (pad {m.barPadding}) · gap{" "}
          <span className={m.gapBelow === 0 ? "text-ink" : "text-alert font-semibold"}>
            {m.gapBelow}
          </span>
        </p>
      )}
    </section>
  );
}
