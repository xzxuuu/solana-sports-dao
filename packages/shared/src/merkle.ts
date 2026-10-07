import { sha256 } from "@noble/hashes/sha256";

/** Matches the on-chain leaf: pubkey bytes || u64 amount little-endian, then SHA-256. */
export function hashLeaf(pubkey: Uint8Array, amount: bigint): Uint8Array {
  if (pubkey.length !== 32) {
    throw new Error("pubkey must be 32 bytes");
  }
  if (amount < 0n || amount > 0xffffffffffffffffn) {
    throw new Error("amount must fit in a u64");
  }
  const data = new Uint8Array(40);
  data.set(pubkey, 0);
  const view = new DataView(data.buffer);
  view.setBigUint64(32, amount, true);
  return sha256(data);
}

export function hashPair(a: Uint8Array, b: Uint8Array): Uint8Array {
  const [left, right] = compareBytes(a, b) <= 0 ? [a, b] : [b, a];
  const buf = new Uint8Array(64);
  buf.set(left, 0);
  buf.set(right, 32);
  return sha256(buf);
}

export type MerkleTree = {
  root: Uint8Array;
  proofs: Uint8Array[][];
};

/**
 * Sorted-pair Merkle tree. An odd node is promoted without being hashed
 * with itself, which matches the on-chain verifier.
 */
export function buildMerkle(leaves: Uint8Array[]): MerkleTree {
  if (leaves.length === 0) {
    throw new Error("merkle tree needs at least one leaf");
  }
  const levels: Uint8Array[][] = [leaves.map((leaf) => Uint8Array.from(leaf))];
  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1];
    const next: Uint8Array[] = [];
    for (let i = 0; i < current.length; i += 2) {
      if (i + 1 < current.length) {
        next.push(hashPair(current[i], current[i + 1]));
      } else {
        next.push(current[i]);
      }
    }
    levels.push(next);
  }

  const proofs = leaves.map((_, leafIndex) => {
    const proof: Uint8Array[] = [];
    let index = leafIndex;
    for (let level = 0; level < levels.length - 1; level += 1) {
      const nodes = levels[level];
      const sibling = index ^ 1;
      if (sibling < nodes.length) {
        proof.push(nodes[sibling]);
      }
      index = Math.floor(index / 2);
    }
    return proof;
  });

  return { root: levels[levels.length - 1][0], proofs };
}

export function verifyMerkle(
  root: Uint8Array,
  leaf: Uint8Array,
  proof: Uint8Array[],
): boolean {
  let computed = leaf;
  for (const sibling of proof) {
    computed = hashPair(computed, sibling);
  }
  return compareBytes(computed, root) === 0;
}

export function proRataShares(
  holders: { wallet: Uint8Array; amount: bigint }[],
  payout: bigint,
): { wallet: Uint8Array; share: bigint }[] {
  const supply = holders.reduce((sum, holder) => sum + holder.amount, 0n);
  if (supply === 0n) return [];
  let allocated = 0n;
  return holders.map((holder, index) => {
    const share =
      index === holders.length - 1
        ? payout - allocated
        : (payout * holder.amount) / supply;
    allocated += share;
    return { wallet: holder.wallet, share };
  });
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}
