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
          <footer className="mt-16 border-t border-line/60">
            <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div>
                <p className="font-display text-xl font-black uppercase leading-none tracking-wide">
                  Lock<span className="text-volt">room</span>
                </p>
                <p className="mt-2 text-xs text-mute">
                  {BRAND.ticker} · bets settle on Polymarket · paid in USDC
                </p>
              </div>
              <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-medium text-mute">
                <Link href="/docs" className="transition hover:text-ink">How it works</Link>
                <Link href="/docs#faq" className="transition hover:text-ink">FAQ</Link>
                <Link href="/docs#risks" className="transition hover:text-ink">Risks</Link>
              </nav>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
