"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";

/** A compact wallet button for narrow headers: "Connect" or the short address. */
export function WalletChip() {
  const { publicKey, disconnect } = useWallet();
  const { setVisible } = useWalletModal();
  const address = publicKey?.toBase58();
  return (
    <button
      type="button"
      onClick={() => (address ? void disconnect() : setVisible(true))}
      aria-label={address ? `Disconnect wallet ${address}` : "Connect a wallet"}
      className="rounded-full border border-line bg-raised px-3 py-1.5 font-display text-[13px] font-extrabold uppercase tracking-wider text-ink transition hover:border-volt"
    >
      {address ? `${address.slice(0, 4)}…${address.slice(-4)}` : "Connect"}
    </button>
  );
}
