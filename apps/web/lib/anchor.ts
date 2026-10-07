"use client";

import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";

const PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_PROGRAM_ID ?? "AnPAy93SKwXmGTcZ6dWJpVkkhec6DbfydsF1ptrzPojw",
);

export function useDaoProgram() {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  if (!wallet) return null;
  return async () => {
    const response = await fetch("/idl/dao_bet_engine.json");
    if (!response.ok) {
      throw new Error("Program IDL is not available yet. Build the Anchor program first.");
    }
    const idl = await response.json();
    const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
    return new Program(idl, provider);
  };
}

export async function castVote(input: {
  program: Program;
  voter: PublicKey;
  roundId: number;
  proposalIndex: number;
  weight: string;
  proof: number[][];
}): Promise<string> {
  const round = pda(["round", le64(input.roundId)]);
  const proposal = pda(["proposal", le64(input.roundId), Buffer.from([input.proposalIndex])]);
  const voteRecord = pda(["vote", le64(input.roundId), input.voter.toBuffer()]);
  const accounts = {
    voter: input.voter,
    treasury: pda(["treasury"]),
    round,
    proposal,
    previousProposal: null as PublicKey | null,
    voteRecord,
    voterAta: input.voter,
    tokenProgram: TOKEN_PROGRAM_ID,
    systemProgram: SystemProgram.programId,
  };
  return input.program.methods
    .castVote(new BN(input.roundId), input.proposalIndex, new BN(input.weight), input.proof)
    .accounts(accounts as never)
    .rpc();
}

export async function claimYield(input: {
  program: Program;
  claimant: PublicKey;
  roundId: number;
  amount: string;
  proof: number[][];
  usdcMint: PublicKey;
  claimantAta: PublicKey;
}): Promise<string> {
  const dividend = pda(["dividend"]);
  return input.program.methods
    .claimYield(new BN(input.roundId), new BN(input.amount), input.proof)
    .accounts({
      claimant: input.claimant,
      treasury: pda(["treasury"]),
      round: pda(["round", le64(input.roundId)]),
      claimRecord: pda(["claim", le64(input.roundId), input.claimant.toBuffer()]),
      dividendAuthority: dividend,
      dividendVault: ata(input.usdcMint, dividend),
      claimantAta: input.claimantAta,
      usdcMint: input.usdcMint,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
      systemProgram: SystemProgram.programId,
    })
    .rpc();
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

function ata(mint: PublicKey, owner: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
  )[0];
}
