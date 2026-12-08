import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ServiceWorkerRegistrar } from "@/components/ServiceWorkerRegistrar";
import { AppChrome } from "@/components/AppChrome";
import { AppScroll } from "@/components/AppScroll";
import { NoPinchZoom } from "@/components/NoPinchZoom";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SHARP",
  description: "Your workout routine, tracked set by set.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "SHARP" },
  icons: { icon: "/icon-192.png", apple: "/apple-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#e8fe53",
  width: "device-width",
  initialScale: 1,
  // An app, not a page: the layout is already built for the phone, so there is
  // nothing to zoom into. See <NoPinchZoom /> for the half iOS ignores.
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} antialiased`}>
      {/* An app shell, not a document: the screen is exactly one viewport tall
          and does not scroll. Only the middle scrolls, so nothing can ever pass
          under the status bar above it or the chrome below it.

          viewportFit:"cover" lets us draw into the status bar area, so the
          top inset is padding here rather than a strip drawn over the page. */}
      <body className="flex h-[100dvh] flex-col overflow-hidden pt-[env(safe-area-inset-top)] text-ink">
        <ServiceWorkerRegistrar />
        <NoPinchZoom />
        <AppScroll>{children}</AppScroll>
        <AppChrome />
      </body>
    </html>
  );
}
