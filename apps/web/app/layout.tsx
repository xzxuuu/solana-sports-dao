import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Big_Shoulders, JetBrains_Mono, Manrope } from "next/font/google";
import { Header } from "../components/Header";
import { Providers } from "../components/Providers";
import { BRAND } from "../lib/brand";
import "./globals.css";

const display = Big_Shoulders({
  subsets: ["latin"],
  weight: ["700", "800", "900"],
  variable: "--font-display",
  // Next has no fallback metrics for this family; skip the adjustment instead of warning.
  adjustFontFallback: false,
});

const body = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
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
      <body className={`${display.variable} ${body.variable} ${mono.variable} font-sans antialiased`}>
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
