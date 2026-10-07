"use client";

import type { Idl, Program } from "@coral-xyz/anchor";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram } from "@solana/web3.js";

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

/** Claim one round's payout. Creates the claimant's USDC account first if they don't have one yet. */
export async function claimYield(input: {
  program: Program;
  claimant: PublicKey;
  roundId: number;
  amount: string;
  proof: number[][];
  usdcMint: PublicKey;
}): Promise<string> {
  const [{ BN }, { createAssociatedTokenAccountIdempotentInstruction }] = await Promise.all([
    import("@coral-xyz/anchor"),
    import("@solana/spl-token"),
  ]);
  const dividend = pda(["dividend"]);
  const claimantAta = associatedTokenAddress(input.usdcMint, input.claimant);
  return input.program.methods
    .claimYield(new BN(input.roundId), new BN(input.amount), input.proof)
    .accountsPartial({
      claimant: input.claimant,
      treasury: pda(["treasury"]),
      round: pda(["round", le64(input.roundId)]),
      claimRecord: pda(["claim", le64(input.roundId), input.claimant.toBuffer()]),
      dividendAuthority: dividend,
      dividendVault: associatedTokenAddress(input.usdcMint, dividend),
      claimantAta,
      usdcMint: input.usdcMint,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .preInstructions([
      createAssociatedTokenAccountIdempotentInstruction(input.claimant, claimantAta, input.claimant, input.usdcMint),
    ])
    .rpc();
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
