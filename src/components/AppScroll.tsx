"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * The app's one scrolling region: everything between the status bar and the
 * bottom chrome.
 *
 * Before this, the whole document scrolled and the chrome was fixed on top of
 * it, so a page slid underneath the tab bar and the session widget — buttons
 * half-visible through them, and the last row of a screen reachable only by
 * over-scrolling past it. Every screen carried its own `paddingBottom: nav +
 * widget + home indicator` to compensate, and that arithmetic was only ever
 * right by accident. Now the page simply ends where the chrome begins.
 *
 * It does have to do one thing the browser did for free: start a new page at
 * the top. Next.js restores scroll on the window, and the window no longer
 * moves. Keyed on the path and not the query, so switching week tabs stays
 * where you were.
 */
export function AppScroll({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    ref.current?.scrollTo(0, 0);
  }, [pathname]);

  // iOS doesn't resize the page for the keyboard; it scrolls the window to
  // reveal the field, even though the window has nothing to scroll. That
  // leaves the shell — tab bar included — parked off the bottom of the screen
  // once the keyboard goes away. Putting it back costs nothing.
  useEffect(() => {
    const reset = () => window.scrollTo(0, 0);
    window.addEventListener("focusout", reset);
    return () => window.removeEventListener("focusout", reset);
  }, []);

  return (
    <div
      ref={ref}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain"
    >
      {children}
    </div>
  );
}
