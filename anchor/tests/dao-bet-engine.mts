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
import { buildBook, buildMerkle, hashLeaf, proRataShares } from "@dao-bet/shared";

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
      .initializeTreasury(10_000, new BN(5 * LAMPORTS_PER_SOL), new BN(30), bridge.publicKey)
      .accountsPartial({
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

  it("splits points, funds the three strongest sides, and pays the merkle claims", async () => {
    await program.methods
      .depositFees(new BN(LAMPORTS_PER_SOL))
      .accountsPartial({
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
      .accountsPartial({ authority: payer.publicKey, treasury, round })
      .rpc();

    // Four games, two sides each. Proposal i belongs to game i >> 1.
    const proposals: PublicKey[] = [];
    for (let index = 0; index < 8; index += 1) {
      proposals.push(await createProposal(program, payer.publicKey, treasury, round, 1, index, index >> 1));
    }

    try {
      await vote(program, voterA, 1, ballot(8, { 0: 60, 2: 30 }), proposals, 70n, tree.proofs[0]);
      assert.fail("a ballot under 100 points should fail");
    } catch (error) {
      assert.match(String(error), /BadAllocation/);
    }

    await vote(program, voterA, 1, ballot(8, { 0: 100 }), proposals, 70n, tree.proofs[0]);
    try {
      // Moving points off proposal 0 without passing it in would leave its tally stale.
      await vote(program, voterA, 1, ballot(8, { 2: 100 }), [proposals[2]], 70n, tree.proofs[0], true);
      assert.fail("a revote must pass every proposal it touches");
    } catch (error) {
      assert.match(String(error), /MissingProposal/);
    }
    await vote(program, voterA, 1, ballot(8, { 0: 40, 2: 30, 4: 20, 6: 10 }), proposals, 70n, tree.proofs[0]);
    await vote(program, voterB, 1, ballot(8, { 0: 20, 3: 50, 6: 30 }), proposals, 30n, tree.proofs[1]);

    try {
      await program.methods
        .setSnapshotRoot(Array.from(tree.root), new BN(1))
        .accountsPartial({ authority: payer.publicKey, treasury, round })
        .rpc();
      assert.fail("snapshot should lock after a vote");
    } catch (error) {
      assert.match(String(error), /SnapshotLocked/);
    }

    try {
      await vote(program, outsider, 1, ballot(8, { 0: 100 }), proposals, 70n, tree.proofs[0]);
      assert.fail("forged proof should fail");
    } catch (error) {
      assert.match(String(error), /InvalidProof/);
    }

    const tallies = await Promise.all(proposals.map((key) => program.account.proposal.fetch(key)));
    assert.deepEqual(
      tallies.map((proposal) => proposal.votes.toNumber()),
      [3400, 0, 2100, 1500, 1400, 0, 1600, 0],
    );
    const opened = await program.account.round.fetch(round);
    assert.equal(opened.totalVoteWeight.toNumber(), 100);

    await program.methods
      .depositFees(new BN(LAMPORTS_PER_SOL / 2))
      .accountsPartial({ payer: payer.publicKey, treasury, systemProgram: SystemProgram.programId })
      .rpc();

    await waitUntil(connection, opened.endTs.toNumber());
    const before = await connection.getBalance(bridge.publicKey);
    await program.methods
      .executeBook()
      .accountsPartial({ treasury, round, bridgeDestination: bridge.publicKey })
      .remainingAccounts(proposals.map(meta))
      .rpc();
    const stake = 1.5 * LAMPORTS_PER_SOL;
    assert.equal((await connection.getBalance(bridge.publicKey)) - before, stake);

    // Game 1 goes to side 2 over side 3, side 4 is under the floor, side 6 just clears it.
    const executed = await program.account.round.fetch(round);
    const funded = executed.book.slice(0, executed.bookLen);
    assert.deepEqual(funded.map((line) => line.proposalIndex), [0, 2, 6]);
    const expected = [3400n, 2100n, 1600n].map((votes) => (BigInt(stake) * votes) / 7100n);
    expected[0] += BigInt(stake) - expected.reduce((sum, share) => sum + share, 0n);
    assert.deepEqual(funded.map((line) => BigInt(line.stakeLamports.toString())), expected);
    assert.equal(executed.stakeLamports.toNumber(), stake);

    // The off-chain rule the board shows must pick the same lines.
    const offChain = buildBook(
      tallies.map((proposal, index) => ({ index, game: index >> 1, crowd: proposal.votes.toNumber() / 100 })),
    );
    assert.deepEqual(offChain.map((line) => line.index), [0, 2, 6]);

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
      .distributeWinnings(new BN(payout.toString()), Array.from(distribution.root))
      .accountsPartial({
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

  it("skips a game the crowd splits evenly and leaves the stake in the treasury", async () => {
    const before = await connection.getBalance(bridge.publicKey);
    const round = await openRound(program, payer.publicKey, treasury, 2, roundPda(program.programId, 1));
    const tree = buildMerkle([
      hashLeaf(voterA.publicKey.toBytes(), 50n),
      hashLeaf(voterB.publicKey.toBytes(), 50n),
    ]);
    const proposals: PublicKey[] = [];
    for (let index = 0; index < 4; index += 1) {
      proposals.push(await createProposal(program, payer.publicKey, treasury, round, 2, index, index >> 1));
    }
    // No snapshot root yet: a production build has no fair way to weigh this vote.
    await assert.rejects(vote(program, voterA, 2, ballot(4, { 0: 100 }), proposals, 50n, tree.proofs[0]), /SnapshotMissing/);
    await program.methods
      .setSnapshotRoot(Array.from(tree.root), new BN(100))
      .accountsPartial({ authority: payer.publicKey, treasury, round })
      .rpc();
    await vote(program, voterA, 2, ballot(4, { 0: 100 }), proposals, 50n, tree.proofs[0]);
    await vote(program, voterB, 2, ballot(4, { 1: 100 }), proposals, 50n, tree.proofs[1]);
    const opened = await program.account.round.fetch(round);
    await waitUntil(connection, opened.endTs.toNumber());
    await program.methods
      .executeBook()
      .accountsPartial({ treasury, round, bridgeDestination: bridge.publicKey })
      .remainingAccounts(proposals.map(meta))
      .rpc();
    const closed = await program.account.round.fetch(round);
    assert.deepEqual(closed.status, { cancelled: {} });
    assert.equal(closed.bookLen, 0);
    assert.equal(await connection.getBalance(bridge.publicKey), before);
  });

  it("opens tomorrow while today waits, and pays a second win after the first was claimed", async () => {
    await program.methods
      .depositFees(new BN(LAMPORTS_PER_SOL))
      .accountsPartial({ payer: payer.publicKey, treasury, systemProgram: SystemProgram.programId })
      .rpc();
    const round = await openRound(program, payer.publicKey, treasury, 3, roundPda(program.programId, 2));
    const tree = buildMerkle([
      hashLeaf(voterA.publicKey.toBytes(), 60n),
      hashLeaf(voterB.publicKey.toBytes(), 40n),
    ]);
    await program.methods
      .setSnapshotRoot(Array.from(tree.root), new BN(100))
      .accountsPartial({ authority: payer.publicKey, treasury, round })
      .rpc();
    const proposals = [
      await createProposal(program, payer.publicKey, treasury, round, 3, 0, 0),
      await createProposal(program, payer.publicKey, treasury, round, 3, 1, 0),
    ];
    await vote(program, voterA, 3, ballot(2, { 0: 100 }), proposals, 60n, tree.proofs[0]);
    await vote(program, voterB, 3, ballot(2, { 0: 70, 1: 30 }), proposals, 40n, tree.proofs[1]);
    const opened = await program.account.round.fetch(round);
    await waitUntil(connection, opened.endTs.toNumber());
    await program.methods
      .executeBook()
      .accountsPartial({ treasury, round, bridgeDestination: bridge.publicKey })
      .remainingAccounts(proposals.map(meta))
      .rpc();
    const executed = await program.account.round.fetch(round);
    assert.deepEqual(executed.status, { executed: {} });
    assert.equal(executed.bookLen, 1);
    assert.equal(executed.book[0].stakeLamports.toNumber(), LAMPORTS_PER_SOL);

    // Tomorrow's form opens before today's games have finished. It takes signed cards.
    const tomorrow = await openRound(program, payer.publicKey, treasury, 4, round, false);
    const sides = [
      await createProposal(program, payer.publicKey, treasury, tomorrow, 4, 0, 0),
      await createProposal(program, payer.publicKey, treasury, tomorrow, 4, 1, 0),
    ];
    // In a signed-card round no holder can cast an on-chain ballot, which would otherwise block the card tally.
    await program.methods
      .setSnapshotRoot(Array.from(tree.root), new BN(100))
      .accountsPartial({ authority: payer.publicKey, treasury, round: tomorrow })
      .rpc();
    await assert.rejects(vote(program, voterA, 4, ballot(2, { 0: 100 }), sides, 60n, tree.proofs[0]), /BallotsOffChain/);

    const payout = 400_000n;
    try {
      await program.methods
        .distributeWinnings(new BN(payout.toString()), Array.from(tree.root))
        .accountsPartial({ authority: payer.publicKey, treasury, round, dividendVault, dividendAuthority, usdcMint })
        .rpc();
      assert.fail("a payout larger than the unassigned vault balance should fail");
    } catch (error) {
      assert.match(String(error), /ZeroPayout/);
    }

    // Round 1 was fully claimed, so the vault is empty and nothing is still owed.
    await mintTo(connection, payer, usdcMint, dividendVault, payer, Number(payout));
    const shares = proRataShares(
      [
        { wallet: voterA.publicKey.toBytes(), amount: 60n },
        { wallet: voterB.publicKey.toBytes(), amount: 40n },
      ],
      payout,
    );
    const distribution = buildMerkle(shares.map((share) => hashLeaf(share.wallet, share.share)));
    await program.methods
      .distributeWinnings(new BN(payout.toString()), Array.from(distribution.root))
      .accountsPartial({ authority: payer.publicKey, treasury, round, dividendVault, dividendAuthority, usdcMint })
      .rpc();
    assert.deepEqual((await program.account.round.fetch(round)).status, { settledWin: {} });

    const ataA = getAssociatedTokenAddressSync(usdcMint, voterA.publicKey);
    const balanceBefore = BigInt((await connection.getTokenAccountBalance(ataA)).value.amount);
    await claim(program, voterA, ataA, 3, shares[0].share, distribution.proofs[0], usdcMint, dividendAuthority, dividendVault, treasury);
    const balanceAfter = BigInt((await connection.getTokenAccountBalance(ataA)).value.amount);
    assert.equal(balanceAfter - balanceBefore, shares[0].share);
    const state = await program.account.treasury.fetch(treasury);
    assert.equal(BigInt(state.accountedDividendUsdc.toString()), payout - shares[0].share);
  });

  it("funds the book from a tally of signed off-chain cards", async () => {
    // Round 4 was opened in the last test with two sides of one game and no snapshot.
    const round = roundPda(program.programId, 4);
    const proposals = [0, 1].map((index) => proposalPda(program.programId, 4, index));
    const writable = proposals.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true }));
    const cardsRoot = Array.from(Buffer.alloc(32, 7));
    const record = (votes: number[], totalWeight: number, signer = payer) =>
      program.methods
        .recordTally(votes.map((vote) => new BN(vote)), new BN(totalWeight), cardsRoot)
        .accountsPartial({ authority: signer.publicKey, treasury, round })
        .remainingAccounts(writable)
        .signers(signer === payer ? [] : [signer])
        .rpc();

    await assert.rejects(record([700, 300], 10), /RoundNotEnded/, "no tally while the form is open");
    await program.methods
      .depositFees(new BN(LAMPORTS_PER_SOL))
      .accountsPartial({ payer: payer.publicKey, treasury, systemProgram: SystemProgram.programId })
      .rpc();
    await waitUntil(connection, (await program.account.round.fetch(round)).endTs.toNumber());

    // Racing the keeper with an early execute can't cancel the day.
    await assert.rejects(
      program.methods.executeBook().accountsPartial({ treasury, round, bridgeDestination: bridge.publicKey }).remainingAccounts(proposals.map(meta)).rpc(),
      /TallyMissing/,
    );
    await assert.rejects(record([700, 300], 10, outsider), /ConstraintHasOne|has_one|2001/, "only the authority posts a tally");
    // Ten units of weight spend exactly 1 000 points; anything else is a forged tally.
    await assert.rejects(record([700, 301], 10), /BadAllocation/);
    await assert.rejects(record([1_000], 10), /BadAllocation/, "one vote per proposal");
    // Final weights (each wallet's lowest balance across the day's checks) can land after the close...
    const setRoot = () =>
      program.methods
        .setSnapshotRoot(Array.from(Buffer.alloc(32, 9)), new BN(10))
        .accountsPartial({ authority: payer.publicKey, treasury, round })
        .rpc();
    await setRoot();
    await record([700, 300], 10);
    await assert.rejects(record([700, 300], 10), /TallyLocked/, "a tally is final");
    // ...but never after the tally that used them.
    await assert.rejects(setRoot(), /SnapshotLocked/);

    const tallied = await program.account.round.fetch(round);
    assert.equal(tallied.totalVoteWeight.toNumber(), 10);
    assert.deepEqual(tallied.cardsRoot, cardsRoot);
    const votes = await Promise.all(proposals.map((key) => program.account.proposal.fetch(key)));
    assert.deepEqual(votes.map((proposal) => proposal.votes.toNumber()), [700, 300]);

    await program.methods
      .executeBook()
      .accountsPartial({ treasury, round, bridgeDestination: bridge.publicKey })
      .remainingAccounts(proposals.map(meta))
      .rpc();
    const executed = await program.account.round.fetch(round);
    assert.deepEqual(executed.status, { executed: {} });
    assert.deepEqual(executed.book.slice(0, executed.bookLen).map((line) => line.proposalIndex), [0]);
    assert.equal(executed.stakeLamports.toNumber(), LAMPORTS_PER_SOL);
  });

  it("closes a signed-card day nobody picked with an empty tally", async () => {
    const round = await openRound(program, payer.publicKey, treasury, 5, roundPda(program.programId, 4), false);
    await waitUntil(connection, (await program.account.round.fetch(round)).endTs.toNumber());
    await assert.rejects(
      program.methods.recordTally([], new BN(1), Array.from(Buffer.alloc(32))).accountsPartial({ authority: payer.publicKey, treasury, round }).rpc(),
      /BadAllocation/,
      "weight with no points is a forged tally",
    );
    await program.methods.recordTally([], new BN(0), Array.from(Buffer.alloc(32))).accountsPartial({ authority: payer.publicKey, treasury, round }).rpc();
    await program.methods.executeBook().accountsPartial({ treasury, round, bridgeDestination: bridge.publicKey }).rpc();
    assert.deepEqual((await program.account.round.fetch(round)).status, { cancelled: {} });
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

function ballot(size: number, picks: Record<number, number>): number[] {
  return Array.from({ length: size }, (_, index) => picks[index] ?? 0);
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
  onchainBallots = true,
) {
  const round = roundPda(program.programId, id);
  await program.methods
    .openRound(new BN(id), onchainBallots)
    .accountsPartial({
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
  game: number,
) {
  const proposal = proposalPda(program.programId, roundId, index);
  await program.methods
    .createProposal(bytes32(roundId * 32 + (index >> 1)), index & 1, game)
    .accountsPartial({
      authority,
      treasury,
      round,
      proposal,
      systemProgram: SystemProgram.programId,
    })
    .rpc();
  return proposal;
}

/**
 * Cast a ballot. By default the touched proposals (old or new percent above
 * zero) are passed in index order; `exact` passes `proposals` as given.
 */
async function vote(
  program: Program<DaoBetEngine>,
  voter: Keypair,
  roundId: number,
  percents: number[],
  proposals: PublicKey[],
  weight: bigint,
  proof: Uint8Array[],
  exact = false,
) {
  const treasury = PublicKey.findProgramAddressSync(
    [Buffer.from("treasury")],
    program.programId,
  )[0];
  const voteRecord = votePda(program.programId, roundId, voter.publicKey);
  let touched = proposals;
  if (!exact) {
    const previous = await program.account.voteRecord.fetchNullable(voteRecord);
    touched = proposals.filter((_, index) => (percents[index] ?? 0) > 0 || (previous?.percents[index] ?? 0) > 0);
  }
  await program.methods
    .castVote(
      new BN(roundId),
      Buffer.from(percents),
      new BN(weight.toString()),
      proof.map((node) => Array.from(node)),
    )
    .accountsPartial({
      voter: voter.publicKey,
      treasury,
      round: roundPda(program.programId, roundId),
      voteRecord,
      voterAta: voter.publicKey,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .remainingAccounts(touched.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })))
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
    .accountsPartial({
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
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const slot = await connection.getSlot();
    const blockTime = await connection.getBlockTime(slot);
    if (blockTime !== null && blockTime >= endTs) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`validator clock did not reach ${endTs}`);
}
