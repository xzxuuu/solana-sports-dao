import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, PublicKey } from "@solana/web3.js";
import { buildMerkle, hashLeaf } from "@dao-bet/shared";
import { config } from "../config";
import { readTokenHolders } from "./keys";

const DUST = 1n;

/**
 * Every wallet's current balance of the governance token, by owner.
 *
 * Accounts owned by a program address (the pump.fun bonding curve, PumpSwap
 * pool vaults, any other PDA) are left out: they can't vote or sign a claim,
 * and counting them would hand the biggest share of every payout to a pool.
 * Both the classic token program and Token-2022 are read, since newer pump.fun
 * coins launch on Token-2022.
 */
export async function readGovernanceBalances(): Promise<Map<string, bigint> | null> {
  if (!config.solanaRpc || !config.governanceMint) return null;
  const connection = new Connection(config.solanaRpc, "confirmed");
  const mint = new PublicKey(config.governanceMint);
  const filter = { memcmp: { offset: 0, bytes: mint.toBase58() } };
  const [classic, extended] = await Promise.all([
    connection.getProgramAccounts(TOKEN_PROGRAM_ID, { filters: [{ dataSize: 165 }, filter] }),
    connection.getProgramAccounts(TOKEN_2022_PROGRAM_ID, { filters: [filter] }),
  ]);
  const holders = readTokenHolders(
    [...classic, ...extended].map((account) => ({ pubkey: account.pubkey, account: { data: Buffer.from(account.account.data) } })),
    DUST,
  );
  const excluded = new Set(config.excludedHolders);
  return new Map(
    holders
      .filter((holder) => PublicKey.isOnCurve(holder.wallet.toBytes()) && !excluded.has(holder.wallet.toBase58()))
      .map((holder) => [holder.wallet.toBase58(), holder.amount]),
  );
}

/** Merkle root over a set of balances, the same tree `set_snapshot_root` stores and `cast_vote` checks. */
export function snapshotTree(balances: Map<string, bigint>): {
  root: Uint8Array;
  supply: bigint;
  holders: { wallet: string; amount: bigint; proof: Uint8Array[] }[];
} | null {
  const holders = [...balances.entries()]
    .filter(([, amount]) => amount > 0n)
    .map(([wallet, amount]) => ({ wallet, amount }))
    .sort((a, b) => a.wallet.localeCompare(b.wallet));
  if (holders.length === 0) return null;
  const tree = buildMerkle(holders.map((holder) => hashLeaf(new PublicKey(holder.wallet).toBytes(), holder.amount)));
  return {
    root: tree.root,
    supply: holders.reduce((sum, holder) => sum + holder.amount, 0n),
    holders: holders.map((holder, index) => ({ ...holder, proof: tree.proofs[index] })),
  };
}

/** Current balances as a snapshot tree. */
export async function snapshotGovernanceMint() {
  const balances = await readGovernanceBalances();
  return balances ? snapshotTree(balances) : null;
}

/**
 * Pump creator fees accrue in the pump `creator-vault` PDA and only move when
 * the creator signs `collect_creator_fee`. The keeper then calls `deposit_fees`
 * so the SOL sits in the program treasury. Raydium positions are out of scope;
 * graduated coins use PumpSwap's creator vault, which uses the same signer.
 */
export function creatorVaultAddress(creator: PublicKey): PublicKey {
  const pump = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
  return PublicKey.findProgramAddressSync(
    [Buffer.from("creator-vault"), creator.toBuffer()],
    pump,
  )[0];
}
