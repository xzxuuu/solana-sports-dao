import type { Metadata, Viewport } from "next";
import Link from "next/link";
import localFont from "next/font/local";
import { Header } from "../components/Header";
import { Providers } from "../components/Providers";
import { BRAND } from "../lib/brand";
import "./globals.css";

// Fonts ship with the app (OFL-licensed variable fonts, Latin subset) so a build never depends on reaching Google.
const display = localFont({
  src: "./fonts/BigShoulders-latin.woff2",
  weight: "700 900",
  variable: "--font-display",
  display: "swap",
  // Next has no fallback metrics for this family; skip the adjustment instead of warning.
  adjustFontFallback: false,
});

const body = localFont({
  src: "./fonts/Manrope-latin.woff2",
  weight: "400 700",
  variable: "--font-body",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? "http://localhost:3000"),
  title: { default: `${BRAND.name} · ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description: BRAND.description,
};

export const viewport: Viewport = {
  themeColor: "#06070c",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${body.variable} font-sans antialiased`}>
        <div className="stadium" aria-hidden />
        <Providers>
          <Header />
          <main className="pb-24">{children}</main>
          <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 border-t border-line/50 px-4 pb-10 pt-6 sm:px-6">
            <p className="text-xs font-medium text-mute">
              {process.env.NEXT_PUBLIC_EXECUTION_MODE === "live"
                ? `${BRAND.name} · bets settle on Polymarket`
                : `${BRAND.name} · practice season · real games, no money moves`}
            </p>
            <nav aria-label="Footer" className="flex gap-5 text-xs font-medium text-mute">
              <Link href="/docs" className="hover:text-ink">How it works</Link>
              <Link href="/docs#faq" className="hover:text-ink">FAQ</Link>
              <Link href="/docs#risks" className="hover:text-ink">Risks</Link>
            </nav>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
