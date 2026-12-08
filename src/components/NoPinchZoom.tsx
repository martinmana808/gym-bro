"use client";

import { useEffect } from "react";

/**
 * Pinch zoom, off.
 *
 * `maximumScale: 1, userScalable: false` in the viewport states the intent and
 * `touch-action: pan-x pan-y` on <html> enforces it — but iOS Safari has
 * ignored `user-scalable=no` since iOS 10 and runs its own pinch gesture over
 * the page regardless. These WebKit-only gesture events are the one thing that
 * stops it there; they only fire for more than one finger, so a tap, a drag and
 * a scroll are untouched.
 *
 * iOS's own Zoom (Settings › Accessibility › Zoom) still magnifies the whole
 * screen, so nobody who needs to enlarge things is shut out.
 */
export function NoPinchZoom() {
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    // Not in TypeScript's DOM event map: these three are Safari's alone.
    const events = ["gesturestart", "gesturechange", "gestureend"];
    for (const name of events) {
      document.addEventListener(name, stop, { passive: false });
    }
    return () => {
      for (const name of events) document.removeEventListener(name, stop);
    };
  }, []);

  return null;
}
