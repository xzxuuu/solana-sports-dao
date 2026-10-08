import { AnchorProvider, BN, Program, Wallet } from "@coral-xyz/anchor";
import { createAssociatedTokenAccountIdempotent, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import fs from "fs";
import path from "path";
import { config } from "../config";
import { loadKeypair } from "./keys";
import { creatorVaultAddress } from "./snapshot";

type Engine = { program: Program; authority: Keypair; connection: Connection };

let cached: Engine | null = null;

const IDL_PATHS = [
  "../../../../anchor/target/idl/dao_bet_engine.json",
  "../../../web/public/idl/dao_bet_engine.json",
];

export function engine(): Engine | null {
  if (cached) return cached;
  const authority = loadKeypair(config.authorityKeypair);
  if (!authority || !config.solanaRpc) return null;
  const idlPath = IDL_PATHS.map((relative) => path.resolve(__dirname, relative)).find((file) => fs.existsSync(file));
  if (!idlPath) return null;
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf8"));
  const connection = new Connection(config.solanaRpc, "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(authority), { commitment: "confirmed" });
  cached = { program: new Program(idl, provider), authority, connection };
  return cached;
}

export function requireEngine(): Engine {
  const loaded = engine();
  if (!loaded) throw new Error("live mode needs AUTHORITY_KEYPAIR, SOLANA_RPC_URL, and a built IDL");
  return loaded;
}

function le64(value: number): Buffer {
  return Buffer.from(new BN(value).toArray("le", 8));
}

export function treasuryPda(programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("treasury")], programId)[0];
}

export function roundPda(programId: PublicKey, roundId: number): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("round"), le64(roundId)], programId)[0];
}

export function proposalPda(programId: PublicKey, roundId: number, index: number): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("proposal"), le64(roundId), Buffer.from([index])],
    programId,
  )[0];
}

type OnChainRound = {
  status: Record<string, unknown>;
  proposalCount: number;
  /** Set once a tally is posted, even an empty one; record_tally refuses a second. */
  tallied: boolean;
  totalVoteWeight: BN;
  cardsRoot: number[];
  book: { proposalIndex: number; stakeLamports: BN }[];
  bookLen: number;
  stakeLamports: BN;
  payoutUsdc: BN;
};

// Anchor's generated account namespace is untyped without the IDL's TS types.
function accounts(program: Program) {
  return program.account as unknown as {
    round: { fetchNullable: (key: PublicKey) => Promise<OnChainRound | null> };
    proposal: { fetchMultiple: (keys: PublicKey[]) => Promise<({ votes: BN } | null)[]> };
    treasury: { fetch: (key: PublicKey) => Promise<{ accountedDividendUsdc: BN; polymarketSvmDeposit: PublicKey; usdcMint: PublicKey }> };
  };
}

export async function fetchOnChainRound(roundId: number): Promise<OnChainRound | null> {
  const { program } = requireEngine();
  return accounts(program).round.fetchNullable(roundPda(program.programId, roundId));
}

/** Open a round. The app takes signed cards; `onchainBallots` switches the round to `cast_vote` instead. */
export async function openOnChainRound(roundId: number, onchainBallots = false): Promise<void> {
  const { program, authority } = requireEngine();
  const programId = program.programId;
  await program.methods
    .openRound(new BN(roundId), onchainBallots)
    .accountsPartial({
      authority: authority.publicKey,
      treasury: treasuryPda(programId),
      round: roundPda(programId, roundId),
      // Optional account: the first round passes an explicit null, which the untyped IDL types don't model.
      previousRound: (roundId === 1 ? null : roundPda(programId, roundId - 1)) as PublicKey,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
}

/** Publish the holder weights as a Merkle root. Allowed until the round's tally exists, so the final weights can replace the opening ones. */
export async function setSnapshotRootOnChain(roundId: number, root: Uint8Array, supply: bigint): Promise<string> {
  const { program, authority } = requireEngine();
  const programId = program.programId;
  return program.methods
    .setSnapshotRoot(Array.from(root), new BN(supply.toString()))
    .accountsPartial({
      authority: authority.publicKey,
      treasury: treasuryPda(programId),
      round: roundPda(programId, roundId),
    })
    .rpc();
}

/** Create on-chain proposals for slate sides the chain doesn't have yet. Indexes must line up. */
export async function createOnChainProposals(
  roundId: number,
  proposals: { index: number; game: number; conditionId: string; outcomeIndex: number }[],
): Promise<void> {
  const { program, authority } = requireEngine();
  const programId = program.programId;
  const onChain = await fetchOnChainRound(roundId);
  if (!onChain) return;
  for (const proposal of proposals) {
    if (proposal.index < onChain.proposalCount) continue;
    if (proposal.index !== onChain.proposalCount) {
      throw new Error(`round ${roundId}: proposal ${proposal.index} is out of order on chain`);
    }
    await program.methods
      .createProposal(Array.from(Buffer.from(proposal.conditionId, "hex")), proposal.outcomeIndex, proposal.game)
      .accountsPartial({
        authority: authority.publicKey,
        treasury: treasuryPda(programId),
        round: roundPda(programId, roundId),
        proposal: proposalPda(programId, roundId, proposal.index),
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    onChain.proposalCount += 1;
  }
}

/** Per-proposal vote tallies as the program stores them. */
export async function fetchOnChainVotes(roundId: number): Promise<bigint[]> {
  const { program } = requireEngine();
  const round = await fetchOnChainRound(roundId);
  if (!round) return [];
  const keys = Array.from({ length: round.proposalCount }, (_, index) => proposalPda(program.programId, roundId, index));
  const proposals = await accounts(program).proposal.fetchMultiple(keys);
  return proposals.map((proposal) => BigInt(proposal?.votes.toString() ?? "0"));
}

/** Post the signed cards' tally after the close, committing to the published cards by `cardsRoot`. */
export async function recordTallyOnChain(roundId: number, votes: bigint[], totalWeight: bigint, cardsRoot: Uint8Array): Promise<string> {
  const { program, authority } = requireEngine();
  const programId = program.programId;
  return program.methods
    .recordTally(
      votes.map((vote) => new BN(vote.toString())),
      new BN(totalWeight.toString()),
      Array.from(cardsRoot),
    )
    .accountsPartial({
      authority: authority.publicKey,
      treasury: treasuryPda(programId),
      round: roundPda(programId, roundId),
    })
    .remainingAccounts(
      votes.map((_, index) => ({ pubkey: proposalPda(programId, roundId, index), isSigner: false, isWritable: true })),
    )
    .rpc();
}

/** Where execute_book will send the stake. */
export async function bridgeDepositOnChain(): Promise<string> {
  const { program } = requireEngine();
  return (await accounts(program).treasury.fetch(treasuryPda(program.programId))).polymarketSvmDeposit.toBase58();
}

export async function setBridgeDepositOnChain(deposit: string): Promise<string> {
  const { program, authority } = requireEngine();
  return program.methods
    .setBridgeDeposit(new PublicKey(deposit))
    .accountsPartial({ authority: authority.publicKey, treasury: treasuryPda(program.programId) })
    .rpc();
}

export async function executeOnChainBook(roundId: number): Promise<OnChainRound> {
  const { program } = requireEngine();
  const programId = program.programId;
  const round = await fetchOnChainRound(roundId);
  if (!round) throw new Error(`round ${roundId} is not on chain`);
  const treasury = await accounts(program).treasury.fetch(treasuryPda(programId));
  await program.methods
    .executeBook()
    .accountsPartial({
      treasury: treasuryPda(programId),
      round: roundPda(programId, roundId),
      bridgeDestination: treasury.polymarketSvmDeposit,
    })
    .remainingAccounts(
      Array.from({ length: round.proposalCount }, (_, index) => ({
        pubkey: proposalPda(programId, roundId, index),
        isSigner: false,
        isWritable: false,
      })),
    )
    .rpc();
  const after = await fetchOnChainRound(roundId);
  if (!after) throw new Error(`round ${roundId} vanished after execute`);
  return after;
}

/** Rounds this wallet has already claimed, read from their claim records. Empty when no chain is configured. */
export async function claimedRounds(wallet: string, roundIds: number[]): Promise<Set<number>> {
  const loaded = engine();
  if (!loaded || roundIds.length === 0) return new Set();
  const owner = new PublicKey(wallet);
  const records = roundIds.map(
    (roundId) => PublicKey.findProgramAddressSync([Buffer.from("claim"), le64(roundId), owner.toBuffer()], loaded.program.programId)[0],
  );
  const infos = await loaded.connection.getMultipleAccountsInfo(records);
  return new Set(roundIds.filter((_, index) => infos[index] !== null));
}

/** Unassigned USDC in the dividend vault: what has arrived but no round has claimed yet. */
export async function unassignedDividendUsdc(): Promise<bigint> {
  const { program, connection } = requireEngine();
  const treasury = await accounts(program).treasury.fetch(treasuryPda(program.programId));
  const dividend = PublicKey.findProgramAddressSync([Buffer.from("dividend")], program.programId)[0];
  const vault = getAssociatedTokenAddressSync(treasury.usdcMint, dividend, true);
  const balance = BigInt((await connection.getTokenAccountBalance(vault)).value.amount);
  const accounted = BigInt(treasury.accountedDividendUsdc.toString());
  return balance > accounted ? balance - accounted : 0n;
}

/**
 * The Solana wallet bridge withdrawals pay out to. It's the keeper's own
 * wallet: the bridge delivers to a wallet's USDC account, so it can't pay the
 * program's vault directly, and routing through the keeper lets the deposit
 * and the claim root land in one transaction.
 */
export function keeperWallet(): string {
  return requireEngine().authority.publicKey.toBase58();
}

/** Make sure the keeper's USDC account exists before a withdrawal is pointed at it. */
export async function ensureKeeperUsdcAccount(): Promise<void> {
  const { program, authority, connection } = requireEngine();
  const treasury = await accounts(program).treasury.fetch(treasuryPda(program.programId));
  await createAssociatedTokenAccountIdempotent(connection, authority, treasury.usdcMint, authority.publicKey);
}

/** USDC waiting in the keeper's wallet, normally a withdrawal that hasn't been distributed yet. */
export async function keeperUsdcBalance(): Promise<bigint> {
  const { program, authority, connection } = requireEngine();
  const treasury = await accounts(program).treasury.fetch(treasuryPda(program.programId));
  const account = getAssociatedTokenAddressSync(treasury.usdcMint, authority.publicKey);
  const balance = await connection.getTokenAccountBalance(account).catch(() => null);
  return balance ? BigInt(balance.value.amount) : 0n;
}

/**
 * Publish a round's claim root. `depositUsdc` moves that much from the
 * keeper's wallet into the dividend vault in the same transaction, so the
 * money and the root it pays out can't land one without the other.
 */
export async function distributeOnChain(roundId: number, payoutUsdc: bigint, root: Uint8Array, depositUsdc = 0n): Promise<string> {
  const { program, authority } = requireEngine();
  const programId = program.programId;
  const treasury = await accounts(program).treasury.fetch(treasuryPda(programId));
  const dividend = PublicKey.findProgramAddressSync([Buffer.from("dividend")], programId)[0];
  const dividendVault = getAssociatedTokenAddressSync(treasury.usdcMint, dividend, true);
  const deposit =
    depositUsdc > 0n
      ? [createTransferInstruction(getAssociatedTokenAddressSync(treasury.usdcMint, authority.publicKey), dividendVault, authority.publicKey, depositUsdc)]
      : [];
  return program.methods
    .distributeWinnings(new BN(payoutUsdc.toString()), Array.from(root))
    .accountsPartial({
      authority: authority.publicKey,
      treasury: treasuryPda(programId),
      round: roundPda(programId, roundId),
      dividendVault,
      dividendAuthority: dividend,
      usdcMint: treasury.usdcMint,
    })
    .preInstructions(deposit)
    .rpc();
}

/**
 * Pump creator fees sit in the creator vault until the creator collects them.
 * Once collected into the creator wallet, everything above a small gas reserve
 * moves into the treasury.
 */
export async function depositCreatorSurplus(): Promise<string | null> {
  const loaded = engine();
  const creator = loadKeypair(config.creatorKeypair);
  if (!loaded || !creator) return null;
  const vault = creatorVaultAddress(creator.publicKey);
  const vaultBalance = await loaded.connection.getBalance(vault);
  if (vaultBalance > 0) {
    console.log(`pump creator vault ${vault.toBase58()} holds ${vaultBalance} lamports to collect`);
  }

  const balance = await loaded.connection.getBalance(creator.publicKey);
  const keep = 50_000_000;
  if (balance <= keep) return null;
  return loaded.program.methods
    .depositFees(new BN(balance - keep))
    .accountsPartial({
      payer: creator.publicKey,
      treasury: treasuryPda(loaded.program.programId),
      systemProgram: SystemProgram.programId,
    })
    .signers([creator])
    .rpc();
}
