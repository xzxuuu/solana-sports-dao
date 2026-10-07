"use client";

import type { AnchorProvider, Idl, Program } from "@coral-xyz/anchor";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";

// Anchor and spl-token are only needed when a wallet actually signs something,
// so they load on demand and stay out of the practice-mode bundle.
const PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PROGRAM_ID ?? "AnPAy93SKwXmGTcZ6dWJpVkkhec6DbfydsF1ptrzPojw",
);
const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

export function useDaoProgram(): (() => Promise<Program>) | null {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  if (!wallet) return null;
  return async () => {
    const [{ AnchorProvider, Program }, response] = await Promise.all([import("@coral-xyz/anchor"), fetch("/idl/dao_bet_engine.json")]);
    if (!response.ok) throw new Error("The program IDL is missing. Build the Anchor program first.");
    const idl = (await response.json()) as Idl;
    return new Program(idl, new AnchorProvider(connection, wallet, { commitment: "confirmed" }));
  };
}

/** Associated token account address, without pulling in spl-token. */
export function associatedTokenAddress(mint: PublicKey, owner: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()], ASSOCIATED_TOKEN_PROGRAM_ID)[0];
}

export type ClaimInput = { roundId: number; amount: string; proof: number[][] };

/** Solana's hard cap on a serialized transaction. */
const MAX_TRANSACTION_BYTES = 1232;

/**
 * Pack instructions into as few transactions as fit under the size cap. Each
 * claim carries its own Merkle proof, which grows with the holder count, so
 * how many fit depends on the day; a fixed batch size would break at scale.
 */
export function packInstructions(
  instructions: TransactionInstruction[],
  feePayer: PublicKey,
  leading: TransactionInstruction[] = [],
): Transaction[] {
  // Any 32 bytes stand in for the blockhash; only the size matters here.
  const sizeOf = (transaction: Transaction) => {
    transaction.feePayer = feePayer;
    transaction.recentBlockhash = SystemProgram.programId.toBase58();
    return transaction.serializeMessage().length + 1 + 64;
  };
  // Transaction.add throws when called with nothing, so build from lists instead.
  const of = (list: TransactionInstruction[]) => (list.length > 0 ? new Transaction().add(...list) : new Transaction());
  if (instructions.length === 0) return [];
  const transactions: Transaction[] = [];
  let current = of(leading);
  for (const instruction of instructions) {
    const candidate = of([...current.instructions, instruction]);
    // Start a new transaction once this one is full. The leading instructions may end up alone, which is fine.
    if (current.instructions.length > 0 && sizeOf(candidate) > MAX_TRANSACTION_BYTES) {
      transactions.push(current);
      current = of([instruction]);
    } else {
      current = candidate;
    }
  }
  transactions.push(current);
  return transactions;
}

/**
 * Collect every outstanding round in as few transactions as possible, signed
 * with one wallet approval. Creates the claimant's USDC account first if they
 * don't have one yet.
 */
export async function claimAll(input: {
  program: Program;
  claimant: PublicKey;
  usdcMint: PublicKey;
  claims: ClaimInput[];
}): Promise<string[]> {
  if (input.claims.length === 0) return [];
  const [{ BN }, { createAssociatedTokenAccountIdempotentInstruction }] = await Promise.all([
    import("@coral-xyz/anchor"),
    import("@solana/spl-token"),
  ]);
  const dividend = pda(["dividend"]);
  const claimantAta = associatedTokenAddress(input.usdcMint, input.claimant);
  const instructions = await Promise.all(
    input.claims.map((claim) =>
      input.program.methods
        .claimYield(new BN(claim.roundId), new BN(claim.amount), claim.proof)
        .accountsPartial({
          claimant: input.claimant,
          treasury: pda(["treasury"]),
          round: pda(["round", le64(claim.roundId)]),
          claimRecord: pda(["claim", le64(claim.roundId), input.claimant.toBuffer()]),
          dividendAuthority: dividend,
          dividendVault: associatedTokenAddress(input.usdcMint, dividend),
          claimantAta,
          usdcMint: input.usdcMint,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .instruction(),
    ),
  );
  const createAta = createAssociatedTokenAccountIdempotentInstruction(input.claimant, claimantAta, input.claimant, input.usdcMint);
  const transactions = packInstructions(instructions, input.claimant, [createAta]);
  const provider = input.program.provider as AnchorProvider;
  return provider.sendAll(transactions.map((tx) => ({ tx })));
}

export function hexToBytes(hex: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < hex.length; i += 2) bytes.push(Number.parseInt(hex.slice(i, i + 2), 16));
  return bytes;
}

function pda(seeds: (string | Buffer | Uint8Array)[]): PublicKey {
  const encoded = seeds.map((seed) => (typeof seed === "string" ? Buffer.from(seed) : seed));
  return PublicKey.findProgramAddressSync(encoded, PROGRAM_ID)[0];
}

function le64(value: number): Buffer {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(BigInt(value));
  return buffer;
}
