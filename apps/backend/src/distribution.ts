import { PublicKey } from "@solana/web3.js";
import { buildMerkle, hashLeaf, proRataShares } from "@dao-bet/shared";

export type Distribution = {
  root: Uint8Array;
  entries: { wallet: string; share: bigint; proof: Uint8Array[] }[];
};

/**
 * One claim tree per winning round: the holders' share of the day's winnings,
 * split by each wallet's weight for the day. Pickers are holders like anyone
 * else. Wallets are sorted so the keeper that publishes the root and the API
 * that serves proofs always build the same tree.
 */
export function distributionTree(holders: { wallet: string; amount: string }[], payout: bigint): Distribution | null {
  const eligible = holders
    .filter((holder) => isPubkey(holder.wallet) && BigInt(holder.amount) > 0n)
    .sort((a, b) => a.wallet.localeCompare(b.wallet));
  if (eligible.length === 0 || payout <= 0n) return null;
  const shares = proRataShares(
    eligible.map((holder) => ({ wallet: new PublicKey(holder.wallet).toBytes(), amount: BigInt(holder.amount) })),
    payout,
  );
  const tree = buildMerkle(eligible.map((holder, index) => hashLeaf(new PublicKey(holder.wallet).toBytes(), shares[index].share)));
  return {
    root: tree.root,
    entries: eligible.map((holder, index) => ({ wallet: holder.wallet, share: shares[index].share, proof: tree.proofs[index] })),
  };
}

export function isPubkey(value: string): boolean {
  try {
    return new PublicKey(value).toBase58() === value;
  } catch {
    return false;
  }
}
