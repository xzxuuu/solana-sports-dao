import { PublicKey } from "@solana/web3.js";
import { SHARP_POT_BPS, buildMerkle, hashLeaf, proRataShares } from "@dao-bet/shared";

export type Distribution = {
  root: Uint8Array;
  entries: { wallet: string; share: bigint; proof: Uint8Array[] }[];
  /** How much of the payout went to the sharp pot; the rest went to holders by balance. */
  sharpPot: bigint;
};

/** A picker's claim on the sharp pot: snapshot balance times their card's sharp score. */
export type PickerWeight = { wallet: string; weight: bigint };

/**
 * One claim tree per winning round. Every holder gets their slice of 90% by
 * snapshot balance; the other 10% goes to that day's pickers by balance times
 * card score. If no card scored, holders get all of it. Each wallet gets a
 * single leaf with both parts added together, so the program's claim
 * instruction doesn't change.
 *
 * Wallets are sorted so the keeper that publishes the root and the API that
 * serves proofs always build the same tree.
 */
export function distributionTree(
  holders: { wallet: string; amount: string }[],
  payout: bigint,
  pickers: PickerWeight[] = [],
): Distribution | null {
  const eligible = holders
    .filter((holder) => isPubkey(holder.wallet) && BigInt(holder.amount) > 0n)
    .sort((a, b) => a.wallet.localeCompare(b.wallet));
  if (eligible.length === 0 || payout <= 0n) return null;

  const sharp = pickers
    .filter((picker) => isPubkey(picker.wallet) && picker.weight > 0n)
    .sort((a, b) => a.wallet.localeCompare(b.wallet));
  const sharpPot = sharp.length > 0 ? (payout * SHARP_POT_BPS) / 10_000n : 0n;

  const amounts = new Map<string, bigint>();
  const credit = (wallet: string, amount: bigint) => amounts.set(wallet, (amounts.get(wallet) ?? 0n) + amount);
  const holderShares = proRataShares(
    eligible.map((holder) => ({ wallet: new PublicKey(holder.wallet).toBytes(), amount: BigInt(holder.amount) })),
    payout - sharpPot,
  );
  eligible.forEach((holder, index) => credit(holder.wallet, holderShares[index].share));
  if (sharpPot > 0n) {
    const pickerShares = proRataShares(
      sharp.map((picker) => ({ wallet: new PublicKey(picker.wallet).toBytes(), amount: picker.weight })),
      sharpPot,
    );
    sharp.forEach((picker, index) => credit(picker.wallet, pickerShares[index].share));
  }

  const wallets = [...amounts.keys()].sort((a, b) => a.localeCompare(b));
  const tree = buildMerkle(wallets.map((wallet) => hashLeaf(new PublicKey(wallet).toBytes(), amounts.get(wallet)!)));
  return {
    root: tree.root,
    entries: wallets.map((wallet, index) => ({ wallet, share: amounts.get(wallet)!, proof: tree.proofs[index] })),
    sharpPot,
  };
}

export function isPubkey(value: string): boolean {
  try {
    return new PublicKey(value).toBase58() === value;
  } catch {
    return false;
  }
}
