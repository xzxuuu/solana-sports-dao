import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import * as anchor from "@coral-xyz/anchor";
import { BN, Program } from "@coral-xyz/anchor";
import type { DaoBetEngine } from "../target/types/dao_bet_engine.ts";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccount,
  createMint,
  getAssociatedTokenAddressSync,
  mintTo,
} from "@solana/spl-token";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import { buildMerkle, hashLeaf, proRataShares } from "@dao-bet/shared";

describe("dao-bet-engine", { timeout: 180_000, concurrency: 1 }, () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.daoBetEngine as Program<DaoBetEngine>;
  const payer = (provider.wallet as anchor.Wallet).payer;
  const connection = provider.connection;
  const bridge = Keypair.generate();
  const voterA = Keypair.generate();
  const voterB = Keypair.generate();
  const outsider = Keypair.generate();

  let governanceMint: PublicKey;
  let usdcMint: PublicKey;
  let treasury: PublicKey;
  let dividendAuthority: PublicKey;
  let dividendVault: PublicKey;

  before(async () => {
    await fund(connection, voterA.publicKey);
    await fund(connection, voterB.publicKey);
    await fund(connection, outsider.publicKey);
    governanceMint = await createMint(connection, payer, payer.publicKey, null, 6);
    usdcMint = await createMint(connection, payer, payer.publicKey, null, 6);
    [treasury] = PublicKey.findProgramAddressSync([Buffer.from("treasury")], program.programId);
    [dividendAuthority] = PublicKey.findProgramAddressSync(
      [Buffer.from("dividend")],
      program.programId,
    );
    dividendVault = getAssociatedTokenAddressSync(usdcMint, dividendAuthority, true);

    await program.methods
      .initializeTreasury(10_000, new BN(5 * LAMPORTS_PER_SOL), new BN(20), bridge.publicKey)
      .accounts({
        authority: payer.publicKey,
        governanceMint,
        usdcMint,
        treasury,
        dividendAuthority,
        dividendVault,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
  });

  it("votes with a snapshot, stakes the fee pool, and pays the merkle claims", async () => {
    await program.methods
      .depositFees(new BN(LAMPORTS_PER_SOL))
      .accounts({
        payer: payer.publicKey,
        treasury,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const round = await openRound(program, payer.publicKey, treasury, 1, null);
    const tree = buildMerkle([
      hashLeaf(voterA.publicKey.toBytes(), 70n),
      hashLeaf(voterB.publicKey.toBytes(), 30n),
    ]);
    await program.methods
      .setSnapshotRoot(Array.from(tree.root), new BN(100))
      .accounts({ authority: payer.publicKey, treasury, round })
      .rpc();

    const proposal0 = await createProposal(program, payer.publicKey, treasury, round, 1, 0, 1);
    const proposal1 = await createProposal(program, payer.publicKey, treasury, round, 1, 1, 2);

    await vote(program, voterA, 1, 0, proposal0, null, 70n, tree.proofs[0]);
    await vote(program, voterA, 1, 1, proposal1, proposal0, 70n, tree.proofs[0]);
    await vote(program, voterA, 1, 0, proposal0, proposal1, 70n, tree.proofs[0]);
    await vote(program, voterB, 1, 0, proposal0, null, 30n, tree.proofs[1]);

    try {
      await program.methods
        .setSnapshotRoot(Array.from(tree.root), new BN(1))
        .accounts({ authority: payer.publicKey, treasury, round })
        .rpc();
      assert.fail("snapshot should lock after a vote");
    } catch (error) {
      assert.match(String(error), /SnapshotLocked/);
    }

    try {
      await vote(program, outsider, 1, 0, proposal0, null, 70n, tree.proofs[0]);
      assert.fail("forged proof should fail");
    } catch (error) {
      assert.match(String(error), /InvalidProof/);
    }

    await program.methods
      .depositFees(new BN(LAMPORTS_PER_SOL / 2))
      .accounts({ payer: payer.publicKey, treasury, systemProgram: SystemProgram.programId })
      .rpc();

    const roundAccount = await program.account.round.fetch(round);
    await waitUntil(connection, roundAccount.endTs.toNumber());
    const before = await connection.getBalance(bridge.publicKey);
    await program.methods
      .executeWinningBet()
      .accounts({ treasury, round, bridgeDestination: bridge.publicKey })
      .remainingAccounts([meta(proposal0), meta(proposal1)])
      .rpc();
    const after = await connection.getBalance(bridge.publicKey);
    assert.equal(after - before, 1.5 * LAMPORTS_PER_SOL);
    const executed = await program.account.round.fetch(round);
    assert.equal(executed.winningIndex, 0);
    assert.equal(executed.stakeLamports.toNumber(), 1.5 * LAMPORTS_PER_SOL);

    const payout = 1_000_000n;
    await mintTo(connection, payer, usdcMint, dividendVault, payer, Number(payout));
    const shares = proRataShares(
      [
        { wallet: voterA.publicKey.toBytes(), amount: 70n },
        { wallet: voterB.publicKey.toBytes(), amount: 30n },
      ],
      payout,
    );
    const distribution = buildMerkle(
      shares.map((share) => hashLeaf(share.wallet, share.share)),
    );
    await program.methods
      .distributeWinnings(true, Array.from(distribution.root))
      .accounts({
        authority: payer.publicKey,
        treasury,
        round,
        dividendVault,
        dividendAuthority,
        usdcMint,
      })
      .rpc();
    const settled = await program.account.round.fetch(round);
    assert.equal(settled.payoutUsdc.toNumber(), Number(payout));

    const ataA = await createAssociatedTokenAccount(connection, payer, usdcMint, voterA.publicKey);
    const ataB = await createAssociatedTokenAccount(connection, payer, usdcMint, voterB.publicKey);
    await claim(program, voterA, ataA, 1, shares[0].share, distribution.proofs[0], usdcMint, dividendAuthority, dividendVault, treasury);
    await claim(program, voterB, ataB, 1, shares[1].share, distribution.proofs[1], usdcMint, dividendAuthority, dividendVault, treasury);
    assert.equal(Number((await connection.getTokenAccountBalance(ataA)).value.amount), Number(shares[0].share));
    assert.equal(Number((await connection.getTokenAccountBalance(ataB)).value.amount), Number(shares[1].share));

    try {
      await claim(program, voterA, ataA, 1, shares[0].share, distribution.proofs[0], usdcMint, dividendAuthority, dividendVault, treasury);
      assert.fail("second claim should fail");
    } catch (error) {
      assert.match(String(error), /already in use|0x0/i);
    }
  });

  it("cancels a tied vote and leaves the stake in the treasury", async () => {
    const before = await connection.getBalance(bridge.publicKey);
    const round = await openRound(program, payer.publicKey, treasury, 2, roundPda(program.programId, 1));
    const tree = buildMerkle([
      hashLeaf(voterA.publicKey.toBytes(), 50n),
      hashLeaf(voterB.publicKey.toBytes(), 50n),
    ]);
    await program.methods
      .setSnapshotRoot(Array.from(tree.root), new BN(100))
      .accounts({ authority: payer.publicKey, treasury, round })
      .rpc();
    const proposal0 = await createProposal(program, payer.publicKey, treasury, round, 2, 0, 3);
    const proposal1 = await createProposal(program, payer.publicKey, treasury, round, 2, 1, 4);
    await vote(program, voterA, 2, 0, proposal0, null, 50n, tree.proofs[0]);
    await vote(program, voterB, 2, 1, proposal1, null, 50n, tree.proofs[1]);
    const opened = await program.account.round.fetch(round);
    await waitUntil(connection, opened.endTs.toNumber());
    await program.methods
      .executeWinningBet()
      .accounts({ treasury, round, bridgeDestination: bridge.publicKey })
      .remainingAccounts([meta(proposal0), meta(proposal1)])
      .rpc();
    const closed = await program.account.round.fetch(round);
    assert.deepEqual(closed.status, { cancelled: {} });
    assert.equal(await connection.getBalance(bridge.publicKey), before);
  });
});

function roundPda(programId: PublicKey, id: number): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("round"), le64(id)],
    programId,
  )[0];
}

function proposalPda(programId: PublicKey, roundId: number, index: number): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("proposal"), le64(roundId), Buffer.from([index])],
    programId,
  )[0];
}

function votePda(programId: PublicKey, roundId: number, voter: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("vote"), le64(roundId), voter.toBuffer()],
    programId,
  )[0];
}

function le64(value: number): Buffer {
  return Buffer.from(new BN(value).toArray("le", 8));
}

function meta(pubkey: PublicKey) {
  return { pubkey, isSigner: false, isWritable: false };
}

function bytes32(seed: number): number[] {
  const bytes = Buffer.alloc(32);
  bytes[31] = seed;
  return Array.from(bytes);
}

async function fund(connection: Connection, pubkey: PublicKey) {
  const signature = await connection.requestAirdrop(pubkey, 2 * LAMPORTS_PER_SOL);
  await connection.confirmTransaction(signature, "confirmed");
}

async function openRound(
  program: Program<DaoBetEngine>,
  authority: PublicKey,
  treasury: PublicKey,
  id: number,
  previousRound: PublicKey | null,
) {
  const round = roundPda(program.programId, id);
  await program.methods
    .openRound(new BN(id))
    .accounts({
      authority,
      treasury,
      round,
      previousRound,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  return round;
}

async function createProposal(
  program: Program<DaoBetEngine>,
  authority: PublicKey,
  treasury: PublicKey,
  round: PublicKey,
  roundId: number,
  index: number,
  seed: number,
) {
  const proposal = proposalPda(program.programId, roundId, index);
  await program.methods
    .createProposal(bytes32(seed), 0)
    .accounts({
      authority,
      treasury,
      round,
      proposal,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  return proposal;
}

async function vote(
  program: Program<DaoBetEngine>,
  voter: Keypair,
  roundId: number,
  proposalIndex: number,
  proposal: PublicKey,
  previousProposal: PublicKey | null,
  weight: bigint,
  proof: Uint8Array[],
) {
  const treasury = PublicKey.findProgramAddressSync(
    [Buffer.from("treasury")],
    program.programId,
  )[0];
  await program.methods
    .castVote(
      new BN(roundId),
      proposalIndex,
      new BN(weight.toString()),
      proof.map((node) => Array.from(node)),
    )
    .accounts({
      voter: voter.publicKey,
      treasury,
      round: roundPda(program.programId, roundId),
      proposal,
      previousProposal,
      voteRecord: votePda(program.programId, roundId, voter.publicKey),
      voterAta: voter.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([voter])
    .rpc();
}

async function claim(
  program: Program<DaoBetEngine>,
  claimant: Keypair,
  claimantAta: PublicKey,
  roundId: number,
  amount: bigint,
  proof: Uint8Array[],
  usdcMint: PublicKey,
  dividendAuthority: PublicKey,
  dividendVault: PublicKey,
  treasury: PublicKey,
) {
  await program.methods
    .claimYield(
      new BN(roundId),
      new BN(amount.toString()),
      proof.map((node) => Array.from(node)),
    )
    .accounts({
      claimant: claimant.publicKey,
      treasury,
      round: roundPda(program.programId, roundId),
      claimRecord: PublicKey.findProgramAddressSync(
        [Buffer.from("claim"), le64(roundId), claimant.publicKey.toBuffer()],
        program.programId,
      )[0],
      dividendAuthority,
      dividendVault,
      claimantAta,
      usdcMint,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .signers([claimant])
    .rpc();
}

async function waitUntil(connection: Connection, endTs: number) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const slot = await connection.getSlot();
    const blockTime = await connection.getBlockTime(slot);
    if (blockTime !== null && blockTime >= endTs) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`validator clock did not reach ${endTs}`);
}
