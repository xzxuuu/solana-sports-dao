import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, PublicKey } from "@solana/web3.js";
import { buildMerkle, hashLeaf } from "@dao-bet/shared";
import { config } from "../config";
import { readTokenHolders } from "./keys";

const DUST = 1n;

export async function snapshotGovernanceMint(): Promise<{
  root: Uint8Array;
  supply: bigint;
  holders: { wallet: string; amount: bigint; proof: Uint8Array[] }[];
} | null> {
  if (!config.solanaRpc || !config.governanceMint) return null;
  const connection = new Connection(config.solanaRpc, "confirmed");
  const mint = new PublicKey(config.governanceMint);
  const accounts = await connection.getProgramAccounts(TOKEN_PROGRAM_ID, {
    filters: [
      { dataSize: 165 },
      { memcmp: { offset: 0, bytes: mint.toBase58() } },
    ],
  });
  const holders = readTokenHolders(
    accounts.map((account) => ({
      pubkey: account.pubkey,
      account: { data: Buffer.from(account.account.data) },
    })),
    DUST,
  );
  if (holders.length === 0) return null;
  const leaves = holders.map((holder) => hashLeaf(holder.wallet.toBytes(), holder.amount));
  const tree = buildMerkle(leaves);
  const supply = holders.reduce((sum, holder) => sum + holder.amount, 0n);
  return {
    root: tree.root,
    supply,
    holders: holders.map((holder, index) => ({
      wallet: holder.wallet.toBase58(),
      amount: holder.amount,
      proof: tree.proofs[index],
    })),
  };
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
