"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { activeSessionView, type ActiveSessionInput } from "@/lib/activeSession";
import { SessionWidget } from "@/components/SessionWidget";
import { startFlusher } from "@/lib/outboxStore";

type Active = ActiveSessionInput & { sessionId: string };

/** Height of the tab bar itself, before the home-indicator inset. */
export const NAV_HEIGHT = "3.25rem";
/**
 * Clearance under the labels for the home indicator.
 *
 * Clamped rather than derived: iOS asks for 34px there, which is more room
 * than the indicator needs and reads as a band of dead colour under the tab
 * bar. Subtracting a fixed amount from the inset was the first attempt and it
 * still trusted the number — this one caps it instead, so whatever any device
 * reports, the gap stays between 6 and 12px. The floor keeps the labels off
 * the edge on a phone that reports no inset at all.
 */
export const NAV_BOTTOM = "clamp(0.375rem, env(safe-area-inset-bottom), 0.75rem)";

/**
 * Where the session page hangs its own live widget. It portals into here
 * rather than positioning a second fixed element above the tab bar: two fixed
 * boxes each doing their own `bottom: NAV_HEIGHT + inset` arithmetic only stay
 * flush while every constant agrees with the nav's real height, and the moment
 * one drifts the widget slides underneath. As a sibling in this container it
 * is simply stacked above the bar, and cannot overlap it at all.
 */
export const SESSION_WIDGET_SLOT = "session-widget-slot";

/**
 * The app's bottom chrome: the tab bar, with the session widget riding on top
 * of it like a music app's mini player. It is the last row of the shell, not
 * a layer over the page: it takes real space, so a page ends where it begins
 * and can never scroll behind it.
 *
 * It fetches the active session itself; App Router keeps the root layout
 * mounted across navigations, so props from there would never notice a session
 * starting or finishing.
 */
export function AppChrome() {
  const pathname = usePathname();
  const [active, setActive] = useState<Active | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [refetch, setRefetch] = useState(0);

  const onSession = pathname.startsWith("/sessions/");
  const hidden = pathname.startsWith("/signin");

  // The chrome is in the root layout and survives navigation, so this is what
  // keeps sets recorded offline going up — wherever in the app you happen to
  // be when the signal comes back, including a session you've since left.
  useEffect(() => startFlusher(), []);

  useEffect(() => {
    if (hidden) return;
    let cancelled = false;
    fetch("/api/active-session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled) setActive(data);
      })
      .catch(() => {}); // offline or signed out — leave it as it was
    return () => {
      cancelled = true;
    };
  }, [hidden, pathname, refetch]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setRefetch((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const counting = active?.restEndsAtMs != null && active.restEndsAtMs > now;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [counting]);

  if (hidden) return null;

  return (
    // Above the session's own full-screen overlays, which are allowed to cover
    // the page but not the controls that close them.
    <div className="relative z-40 shrink-0">
      {/* On the session page the runner renders its own copy, with the
          pause/stop controls and live state. */}
      {active && !onSession && (
        <Link
          href={`/sessions/${active.sessionId}`}
          aria-label="Return to your session"
          className="block active:opacity-90"
        >
          <SessionWidget
            view={activeSessionView(active, now)}
            trailing={
              <span className="grid size-11 shrink-0 place-items-center text-2xl text-ink/35">
                ›
              </span>
            }
          />
        </Link>
      )}
      {/* Filled by the session page's own widget, which has live state the
          polled copy above can't know about (rest countdown, pause). */}
      <div id={SESSION_WIDGET_SLOT} />
      <NavBar
        hasSession={Boolean(active)}
        sessionId={active?.sessionId ?? null}
        hasWidget={Boolean(active)}
      />
    </div>
  );
}

export function NavBar({
  hasSession,
  sessionId,
  hasWidget,
}: {
  hasSession: boolean;
  sessionId: string | null;
  /** A widget sits directly above, so the two read as one surface. */
  hasWidget: boolean;
}) {
  const pathname = usePathname();
  const tabs = [
    { href: "/workouts", label: "Workouts", icon: <DumbbellIcon />, match: /^\/workouts/ },
    { href: "/history", label: "History", icon: <ClockIcon />, match: /^\/history/ },
    {
      href: hasSession && sessionId ? `/sessions/${sessionId}` : null,
      label: "Session",
      icon: <PlayIcon />,
      match: /^\/sessions/,
    },
    { href: "/settings", label: "Settings", icon: <GearIcon />, match: /^\/settings/ },
  ];

  return (
    <nav
      className={`bg-canvas ${hasWidget ? "" : "border-t border-ink/12"}`}
      style={{ paddingBottom: NAV_BOTTOM }}
    >
      <div className="mx-auto flex w-full max-w-md" style={{ height: NAV_HEIGHT }}>
        {tabs.map((t) => {
          const activeTab = t.match.test(pathname);
          const cls = `flex flex-1 flex-col items-center justify-center gap-1 text-[0.65rem] font-semibold tracking-wide transition ${
            activeTab ? "text-ink" : "text-ink/35"
          }`;
          if (!t.href) {
            return (
              <span key={t.label} className={`${cls} opacity-40`} aria-disabled>
                {t.icon}
                {t.label}
              </span>
            );
          }
          return (
            <Link key={t.label} href={t.href} className={cls} aria-current={activeTab ? "page" : undefined}>
              {t.icon}
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

const ICON = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", "aria-hidden": true } as const;

const DumbbellIcon = () => (
  <svg {...ICON} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
    <path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10" />
  </svg>
);
const ClockIcon = () => (
  <svg {...ICON} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
const PlayIcon = () => (
  <svg {...ICON} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
    <path d="M9 6.5v11l8.5-5.5L9 6.5Z" />
  </svg>
);
const GearIcon = () => (
  <svg {...ICON} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3.5v2M12 18.5v2M4.9 7.8l1.7 1M17.4 15.2l1.7 1M4.9 16.2l1.7-1M17.4 8.8l1.7-1" />
  </svg>
);
