import { AnchorProvider, BN, Program, Wallet } from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import fs from "fs";
import path from "path";
import { config } from "../config";
import { loadKeypair } from "./keys";
import { creatorVaultAddress } from "./snapshot";

type Engine = Program;

let cached: { program: Engine; authority: Keypair; connection: Connection } | null = null;

export function engine(): { program: Engine; authority: Keypair; connection: Connection } | null {
  if (cached) return cached;
  const authority = loadKeypair(config.authorityKeypair);
  if (!authority || !config.solanaRpc) return null;
  const idlPath = path.resolve(__dirname, "../../../../anchor/target/idl/dao_bet_engine.json");
  if (!fs.existsSync(idlPath)) return null;
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));
  const connection = new Connection(config.solanaRpc, "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(authority), { commitment: "confirmed" });
  const program = new Program(idl, provider);
  cached = { program, authority, connection };
  return cached;
}

export function treasuryPda(programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("treasury")], programId)[0];
}

export function roundPda(programId: PublicKey, roundId: number): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("round"), Buffer.from(new BN(roundId).toArray("le", 8))],
    programId,
  )[0];
}

export async function depositCreatorSurplus(): Promise<string | null> {
  const loaded = engine();
  const creator = loadKeypair(config.creatorKeypair);
  if (!loaded || !creator) return null;
  const vault = creatorVaultAddress(creator.publicKey);
  const vaultBalance = await loaded.connection.getBalance(vault);
  console.log(`pump creator vault ${vault.toBase58()} holds ${vaultBalance} lamports`);

  const balance = await loaded.connection.getBalance(creator.publicKey);
  const keep = 50_000_000;
  if (balance <= keep) return null;
  const amount = balance - keep;
  const signature = await loaded.program.methods
    .depositFees(new BN(amount))
    .accounts({
      payer: creator.publicKey,
      treasury: treasuryPda(loaded.program.programId),
      systemProgram: SystemProgram.programId,
    })
    .signers([creator])
    .rpc();
  return signature;
}

export async function openOnChainRound(input: {
  roundId: number;
  snapshotRoot: number[];
  snapshotSupply: bigint;
  proposals: { conditionId: string; outcomeIndex: number }[];
}): Promise<void> {
  const loaded = engine();
  if (!loaded) return;
  const programId = loaded.program.programId;
  const roundAccounts = {
    authority: loaded.authority.publicKey,
    treasury: treasuryPda(programId),
    round: roundPda(programId, input.roundId),
    previousRound: input.roundId === 1 ? null : roundPda(programId, input.roundId - 1),
    systemProgram: SystemProgram.programId,
  };
  await loaded.program.methods
    .openRound(new BN(input.roundId))
    .accounts(roundAccounts as never)
    .rpc();
  await loaded.program.methods
    .setSnapshotRoot(input.snapshotRoot, new BN(input.snapshotSupply.toString()))
    .accounts({
      authority: loaded.authority.publicKey,
      treasury: treasuryPda(programId),
      round: roundPda(programId, input.roundId),
    })
    .rpc();
  for (const [index, proposal] of input.proposals.entries()) {
    const condition = Buffer.from(proposal.conditionId.replace(/^0x/, ""), "hex");
    await loaded.program.methods
      .createProposal(Array.from(condition), proposal.outcomeIndex)
      .accounts({
        authority: loaded.authority.publicKey,
        treasury: treasuryPda(programId),
        round: roundPda(programId, input.roundId),
        proposal: PublicKey.findProgramAddressSync(
          [
            Buffer.from("proposal"),
            Buffer.from(new BN(input.roundId).toArray("le", 8)),
            Buffer.from([index]),
          ],
          programId,
        )[0],
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  }
}
