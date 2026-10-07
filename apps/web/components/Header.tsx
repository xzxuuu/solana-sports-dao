"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";

const links = [
  { href: "/", label: "Vote" },
  { href: "/claim", label: "Claim" },
  { href: "/history", label: "History" },
];

export function Header() {
  const pathname = usePathname();
  return (
    <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5">
      <Link href="/" className="font-display text-2xl tracking-[0.18em]">
        DAO-BET
      </Link>
      <nav className="flex items-center gap-1 rounded-full border border-line bg-panel/80 p-1">
        {links.map((link) => {
          const active = pathname === link.href;
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`rounded-full px-4 py-1.5 font-display text-sm tracking-[0.14em] ${
                active ? "bg-lime text-pitch" : "text-mute hover:text-bone"
              }`}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
      <WalletMultiButton />
    </header>
  );
}
