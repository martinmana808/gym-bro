import { execSync } from "node:child_process";
import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";

// Which build is on the phone. A home-screen PWA has no address bar and no
// pull-to-refresh, so "I deployed it" and "you are looking at it" are two
// different facts, and we had no way to tell them apart.
const buildId =
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ??
  (() => {
    try {
      return execSync("git rev-parse --short HEAD", {
        stdio: ["ignore", "pipe", "ignore"],
      })
        .toString()
        .trim();
    } catch {
      return "local";
    }
  })();

// Testing on a phone means hitting the dev server at this Mac's LAN address,
// which Next treats as a cross-origin request and blocks for dev assets.
// Read the addresses off the machine so a new DHCP lease doesn't break it.
const lanOrigins = Object.values(networkInterfaces())
  .flat()
  .filter((i) => i && i.family === "IPv4" && !i.internal)
  .map((i) => i!.address);

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_BUILD: buildId,
    // Formatted here, in Martin's timezone, rather than on the client: a date
    // the server and the phone would each format for themselves is a
    // hydration mismatch, and a state hook to dodge that is a lot of
    // machinery for a line that never changes after the build.
    NEXT_PUBLIC_BUILT_AT: new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/Argentina/Buenos_Aires",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date()),
  },
  allowedDevOrigins: lanOrigins,
  // The dev badge sits bottom-left, right on top of the Workouts tab.
  devIndicators: false,
  // PGlite ships WASM assets that must not be bundled by the server compiler.
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  async headers() {
    return [
      {
        // Never cache the service worker, or a push fix could take days to land.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
