"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { LIVE } from "../lib/format";
import { useCurrentRound } from "../lib/useRound";
import { useCountdown } from "./Countdown";
import { Logo } from "./Logo";

const links = [
  { href: "/board", label: "Today" },
  { href: "/results", label: "Results" },
  { href: "/winnings", label: "Winnings" },
  { href: "/docs", label: "Docs" },
];

export function Header() {
  const pathname = usePathname();
  // Wallets only do something once the token is live; in practice season the button would just confuse.
  const showWallet = LIVE;

  return (
    <header className="sticky top-0 z-40 border-b border-line/60 bg-night/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6">
        <Logo />
        <nav aria-label="Main" className="ml-auto flex h-full items-stretch gap-4 sm:ml-10 sm:mr-auto sm:gap-7">
          {links.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex items-center font-display text-[15px] font-extrabold uppercase tracking-wider transition ${
                  active ? "text-ink" : "text-mute hover:text-ink"
                }`}
              >
                {link.label}
                {active ? <span className="absolute inset-x-0 -bottom-px h-0.5 bg-volt" /> : null}
              </Link>
            );
          })}
        </nav>
        <div className="hidden items-center gap-5 md:flex">
          {pathname === "/board" ? null : <LockTime />}
          {showWallet ? <WalletMultiButton /> : null}
        </div>
      </div>
    </header>
  );
}

function LockTime() {
  const { round } = useCurrentRound();
  const { ms, parts } = useCountdown(round?.endTs ?? null);
  if (!round) return null;
  return (
    <Link href="/board" className="text-[13px] tabular-nums text-mute transition hover:text-ink">
      {ms > 0 ? (
        <>
          Locks in <span className="font-semibold text-ink">{parts.join(":")}</span>
        </>
      ) : (
        "Locking now"
      )}
    </Link>
  );
}
