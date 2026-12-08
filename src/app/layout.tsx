import type { Metadata } from "next";
import { headers } from "next/headers";
import { Orbitron, JetBrains_Mono } from "next/font/google";
import { isCspNonce } from "@/lib/cspPolicy";
import "./globals.css";
import VersionCorner from "@/components/VersionCorner";
import MotionProvider from "@/components/MotionProvider";

const orbitron = Orbitron({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-heading",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "SG-ERP",
  description: "Internal ERP for Seaguard Marine Systems",
};

const THEME_INIT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem("theme");
    var dark = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.classList.toggle("dark", dark);
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // The request's nonce for the strict content policy, report-only since
  // 0.5.37 (middleware.ts, lib/cspPolicy.ts). The theme script is the app's
  // own inline script, so it carries the nonce like Next.js's scripts do.
  // Reading the request headers renders every page per request, which a
  // nonce needs (a page built ahead of time can't know it); almost every
  // page already was, through its session check.
  // suppressHydrationWarning: browsers hide a nonce from the page once it's
  // loaded, so React would otherwise warn that the attribute differs.
  const nonce = headers().get("x-nonce");
  return (
    <html lang="en" suppressHydrationWarning className={`${orbitron.variable} ${jetbrainsMono.variable}`}>
      <head>
        <script
          nonce={isCspNonce(nonce) ? nonce : undefined}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
        />
      </head>
      <body className="min-h-screen bg-paper text-ink dark:bg-neutral-950 dark:text-neutral-100 transition-colors">
        <MotionProvider>
          {children}
          <VersionCorner />
        </MotionProvider>
      </body>
    </html>
  );
}
