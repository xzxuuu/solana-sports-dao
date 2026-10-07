import type { Metadata } from "next";
import { Barlow_Condensed, IBM_Plex_Sans } from "next/font/google";
import { Header } from "../components/Header";
import { Providers } from "../components/Providers";
import "./globals.css";

const display = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
});

const body = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-body",
});

export const metadata: Metadata = {
  title: "DAO-Bet",
  description: "Token-weighted sports votes routed to Polymarket",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${body.variable} font-sans antialiased`}>
        <Providers>
          <Header />
          <main className="mx-auto max-w-6xl px-5 pb-16">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
