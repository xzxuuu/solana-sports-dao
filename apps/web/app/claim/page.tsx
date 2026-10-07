"use client";

import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import type { ClaimView } from "@dao-bet/shared";
import { getClaim, usdcUnits } from "../../lib/api";
import { claimYield, useDaoProgram } from "../../lib/anchor";

const GOVERNANCE_MINT = process.env.NEXT_PUBLIC_GOVERNANCE_MINT ?? "";
const USDC_MINT = process.env.NEXT_PUBLIC_USDC_MINT ?? "";

export default function ClaimPage() {
  const { publicKey } = useWallet();
  const { connection } = useConnection();
  const loadProgram = useDaoProgram();
  const [claim, setClaim] = useState<ClaimView | null>(null);
  const [tokenBalance, setTokenBalance] = useState("—");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getClaim(publicKey?.toBase58())
      .then(setClaim)
      .catch(() => setMessage("Claim data is unavailable until the backend is running."));
  }, [publicKey]);

  useEffect(() => {
    if (!publicKey || !GOVERNANCE_MINT) {
      setTokenBalance(publicKey ? "Mint not configured" : "—");
      return;
    }
    const mint = new PublicKey(GOVERNANCE_MINT);
    const ata = getAssociatedTokenAddressSync(mint, publicKey);
    connection
      .getTokenAccountBalance(ata)
      .then((balance) => setTokenBalance(balance.value.uiAmountString ?? "0"))
      .catch(() => setTokenBalance("0"));
  }, [connection, publicKey]);

  async function onClaim() {
    setMessage("");
    if (!publicKey || !loadProgram) {
      setMessage("Connect Phantom or Solflare to claim profits.");
      return;
    }
    if (!USDC_MINT) {
      setMessage("Set NEXT_PUBLIC_USDC_MINT before claiming on-chain.");
      return;
    }
    const next = claim?.claims[0];
    if (!next) {
      setMessage("No claimable payout for this wallet.");
      return;
    }
    setBusy(true);
    try {
      const program = await loadProgram();
      const usdc = new PublicKey(USDC_MINT);
      const claimantAta = getAssociatedTokenAddressSync(usdc, publicKey);
      const signature = await claimYield({
        program,
        claimant: publicKey,
        roundId: next.roundId,
        amount: next.amount,
        proof: next.proof.map(hexToBytes),
        usdcMint: usdc,
        claimantAta,
      });
      setMessage(`Claim sent: ${signature}`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Claim failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-4 border border-line bg-panel p-6">
      <h1 className="font-display text-4xl tracking-wide">Claim profits</h1>
      <Row label="Token balance" value={tokenBalance} />
      <Row label="Claimable USDC" value={claim ? usdcUnits(claim.claimableUsdc) : "—"} />
      <Row label="Total distributed" value={claim ? usdcUnits(claim.totalDistributedUsdc) : "—"} />
      <button
        type="button"
        disabled={busy}
        onClick={onClaim}
        className="w-full bg-lime py-3 font-display text-xl tracking-[0.14em] text-pitch disabled:opacity-50"
      >
        {busy ? "Claiming" : "Claim profits"}
      </button>
      {message ? <p className="text-sm text-mute">{message}</p> : null}
    </div>
  );
}

function hexToBytes(hex: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(Number.parseInt(hex.slice(i, i + 2), 16));
  }
  return bytes;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-end justify-between border-b border-line py-3">
      <span className="text-xs uppercase tracking-[0.16em] text-mute">{label}</span>
      <span className="font-display text-3xl">{value}</span>
    </div>
  );
}
