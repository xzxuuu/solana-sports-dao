"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useCurrentRound } from "../lib/useRound";
import { useCountdown } from "./Countdown";
import { Logo } from "./Logo";
import { WalletChip } from "./WalletChip";

const links = [
  { href: "/board", label: "Today" },
  { href: "/results", label: "Results" },
  { href: "/winnings", label: "Winnings" },
  { href: "/docs", label: "Docs" },
];

/**
 * On a phone the tabs sit in their own row under the logo and wallet, so nothing
 * gets pushed past the edge. From `sm` up they share the top row.
 */
export function Header() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-line/60 bg-night/85 backdrop-blur-xl">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex h-14 items-center gap-4 sm:h-16 sm:gap-8">
          <Logo />
          <nav aria-label="Main" className="hidden h-full flex-1 items-stretch gap-7 sm:flex">
            <Tabs pathname={pathname} className="flex items-center" />
          </nav>
          <div className="ml-auto flex items-center gap-5">
            <div className="hidden items-center gap-5 md:flex">
              {pathname === "/board" ? null : <LockTime />}
              <WalletMultiButton />
            </div>
            <div className="md:hidden">
              <WalletChip />
            </div>
          </div>
        </div>
        <nav aria-label="Main" className="-mx-4 grid h-11 grid-cols-4 border-t border-line/50 sm:hidden">
          <Tabs pathname={pathname} className="flex items-center justify-center" />
        </nav>
      </div>
    </header>
  );
}

function Tabs({ pathname, className }: { pathname: string; className: string }) {
  return (
    <>
      {links.map((link) => {
        const active = pathname === link.href;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`relative font-display text-[15px] font-extrabold uppercase tracking-wider transition ${className} ${
              active ? "text-ink" : "text-mute hover:text-ink"
            }`}
          >
            {link.label}
            {active ? <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-volt sm:inset-x-0" /> : null}
          </Link>
        );
      })}
    </>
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
