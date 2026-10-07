import fs from "fs";
import path from "path";
import { Keypair, PublicKey } from "@solana/web3.js";

export function loadKeypair(source: string): Keypair | null {
  if (!source) return null;
  const raw = source.trim().startsWith("[")
    ? source
    : fs.readFileSync(path.resolve(source), "utf8");
  const secret = JSON.parse(raw) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

export function readTokenHolders(
  accounts: { account: { data: Buffer }; pubkey: PublicKey }[],
  dust: bigint,
): { wallet: PublicKey; amount: bigint }[] {
  const totals = new Map<string, bigint>();
  for (const account of accounts) {
    const data = account.account.data;
    if (data.length < 72) continue;
    const owner = new PublicKey(data.subarray(32, 64));
    const amount = data.readBigUInt64LE(64);
    if (amount <= dust) continue;
    const key = owner.toBase58();
    totals.set(key, (totals.get(key) ?? 0n) + amount);
  }
  return [...totals.entries()].map(([wallet, amount]) => ({
    wallet: new PublicKey(wallet),
    amount,
  }));
}
