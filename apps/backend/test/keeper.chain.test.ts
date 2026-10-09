/**
 * Runs the live keeper's Solana half against the real program on a local validator:
 * snapshot, open, propose, vote, tally, execute, distribute, claim.
 *
 *   solana-test-validator --reset --bpf-program AnPAy93SKwXmGTcZ6dWJpVkkhec6DbfydsF1ptrzPojw ../../anchor/target/deploy/dao_bet_engine.so
 *   CHAIN_TEST_RPC=http://127.0.0.1:8899 node --import tsx --test test/keeper.chain.test.ts
 *
 * Polymarket (orders, redemption, bridging) is not exercised here.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { before, describe, it } from "node:test";
import { AnchorProvider, BN, Program, Wallet } from "@coral-xyz/anchor";
import { ed25519 } from "@noble/curves/ed25519";
import { ballotMessage, cardsDigest } from "@dao-bet/shared";
import { createAssociatedTokenAccount, createMint, getOrCreateAssociatedTokenAccount, transfer, getAssociatedTokenAddressSync, mintTo, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram } from "@solana/web3.js";

const rpc = process.env.CHAIN_TEST_RPC;
const testDb = process.env.TEST_DATABASE_URL;
if (testDb && /test/i.test(new URL(testDb).pathname)) process.env.DATABASE_URL = testDb;
const walletPath = path.resolve(__dirname, "../../../anchor/test-wallet.json");
const skip = !rpc ? "CHAIN_TEST_RPC is not set" : !fs.existsSync(walletPath) ? "anchor/test-wallet.json is missing" : false;

describe("live keeper on a local validator", { skip, concurrency: false, timeout: 120_000 }, () => {
  const connection = new Connection(rpc ?? "http://127.0.0.1:8899", "confirmed");
  const authority = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(walletPath, "utf8")) as number[]));
  const bridge = Keypair.generate();
  const voters = [Keypair.generate(), Keypair.generate()];
  let keeper: typeof import("../src/solana/treasury");
  let snapshot: typeof import("../src/solana/snapshot");
  let distribution: typeof import("../src/distribution");
  let usdcMint: PublicKey;
  let governanceMintKey: PublicKey;

  const fund = async (key: PublicKey) => {
    const signature = await connection.requestAirdrop(key, 5 * LAMPORTS_PER_SOL);
    await connection.confirmTransaction(signature, "confirmed");
  };

  before(async () => {
    for (const key of [authority.publicKey, ...voters.map((voter) => voter.publicKey)]) await fund(key);
    const governanceMint = await createMint(connection, authority, authority.publicKey, null, 6);
    governanceMintKey = governanceMint;
    usdcMint = await createMint(connection, authority, authority.publicKey, null, 6);
    for (const [index, voter] of voters.entries()) {
      const ata = await createAssociatedTokenAccount(connection, authority, governanceMint, voter.publicKey);
      await mintTo(connection, authority, governanceMint, ata, authority, [700, 300][index]);
    }
    // A pool-style account owned by a program address, like the pump.fun bonding curve. It must never count.
    {
      const pool = PublicKey.findProgramAddressSync([Buffer.from("bonding-curve")], SystemProgram.programId)[0];
      const vault = await getOrCreateAssociatedTokenAccount(connection, authority, governanceMint, pool, true);
      await mintTo(connection, authority, governanceMint, vault.address, authority, 50_000);
    }
    // The keeper reads its configuration at import time.
    Object.assign(process.env, {
      EXECUTION_MODE: "live",
      SOLANA_RPC_URL: rpc,
      AUTHORITY_KEYPAIR: walletPath,
      GOVERNANCE_MINT: governanceMint.toBase58(),
      POLYGON_WALLET: "0x00000000000000000000000000000000000000aa",
    });
    keeper = await import("../src/solana/treasury");
    snapshot = await import("../src/solana/snapshot");
    distribution = await import("../src/distribution");

    const { program } = keeper.requireEngine();
    const dividend = PublicKey.findProgramAddressSync([Buffer.from("dividend")], program.programId)[0];
    await program.methods
      .initializeTreasury(10_000, new BN(5 * LAMPORTS_PER_SOL), new BN(10), bridge.publicKey)
      .accountsPartial({
        authority: authority.publicKey,
        governanceMint,
        usdcMint,
        treasury: keeper.treasuryPda(program.programId),
        dividendAuthority: dividend,
        dividendVault: getAssociatedTokenAddressSync(usdcMint, dividend, true),
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    await program.methods
      .depositFees(new BN(2 * LAMPORTS_PER_SOL))
      .accountsPartial({ payer: authority.publicKey, treasury: keeper.treasuryPda(program.programId), systemProgram: SystemProgram.programId })
      .rpc();
  });

  it("carries a round from snapshot to claim", async () => {
    const { program } = keeper.requireEngine();
    const holders = await snapshot.snapshotGovernanceMint();
    assert.ok(holders);
    assert.equal(holders.supply, 1000n);

    // This round exercises the trustless on-chain ballot path.
    await keeper.openOnChainRound(1, true);
    await keeper.setSnapshotRootOnChain(1, holders.root, holders.supply);
    // Two games, two sides each. Calling twice must not duplicate anything.
    const slate = [0, 1, 2, 3].map((index) => ({ index, game: index >> 1, conditionId: (index >> 1).toString(16).padStart(64, "0"), outcomeIndex: index & 1 }));
    await keeper.createOnChainProposals(1, slate.slice(0, 2));
    await keeper.createOnChainProposals(1, slate);
    assert.equal((await keeper.fetchOnChainRound(1))?.proposalCount, 4);

    const ballots = [
      [70, 0, 30, 0],
      [0, 0, 0, 100],
    ];
    for (const [position, voter] of voters.entries()) {
      const entry = holders.holders.find((holder) => holder.wallet === voter.publicKey.toBase58());
      assert.ok(entry);
      await program.methods
        .castVote(new BN(1), Buffer.from(ballots[position]), new BN(entry.amount.toString()), entry.proof.map((node) => Array.from(node)))
        .accountsPartial({
          voter: voter.publicKey,
          treasury: keeper.treasuryPda(program.programId),
          round: keeper.roundPda(program.programId, 1),
          voteRecord: PublicKey.findProgramAddressSync(
            [Buffer.from("vote"), Buffer.from(new BN(1).toArray("le", 8)), voter.publicKey.toBuffer()],
            program.programId,
          )[0],
          voterAta: voter.publicKey,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .remainingAccounts(
          ballots[position].flatMap((percent, index) =>
            percent > 0 ? [{ pubkey: keeper.proposalPda(program.programId, 1, index), isSigner: false, isWritable: true }] : [],
          ),
        )
        .signers([voter])
        .rpc();
    }

    // Weight times points: 700 × 70 = 49 000 (49% of 1 000 × 100); side 3 gets 300 × 100.
    assert.deepEqual(await keeper.fetchOnChainVotes(1), [49_000n, 0n, 21_000n, 30_000n]);

    const opened = await keeper.fetchOnChainRound(1);
    assert.ok(opened);
    await waitForClock(connection, opened.endTs.toNumber());
    const before = await connection.getBalance(bridge.publicKey);
    const executed = await keeper.executeOnChainBook(1);
    assert.ok("executed" in executed.status);
    // Game 1 goes to side 3 (30%) over side 2 (21%). Lines: side 0 at 49, side 3 at 30.
    assert.deepEqual(executed.book.slice(0, executed.bookLen).map((line) => line.proposalIndex), [0, 3]);
    assert.equal((await connection.getBalance(bridge.publicKey)) - before, 2 * LAMPORTS_PER_SOL);

    // The bridge withdrawal lands in the keeper's own wallet. Distributing moves it into the
    // dividend vault and publishes a root over the snapshot in one transaction.
    await keeper.ensureKeeperUsdcAccount();
    await mintTo(connection, authority, usdcMint, getAssociatedTokenAddressSync(usdcMint, authority.publicKey), authority, 5_000_000);
    const payout = await keeper.keeperUsdcBalance();
    assert.equal(payout, 5_000_000n);
    assert.equal(await keeper.unassignedDividendUsdc(), 0n);
    const tree = distribution.distributionTree(
      holders.holders.map((holder) => ({ wallet: holder.wallet, amount: holder.amount.toString() })),
      payout,
    );
    assert.ok(tree);
    await keeper.distributeOnChain(1, payout, tree.root, payout);
    assert.equal(await keeper.keeperUsdcBalance(), 0n);
    assert.equal(await keeper.unassignedDividendUsdc(), 0n);
    assert.equal((await keeper.fetchOnChainRound(1))?.payoutUsdc.toString(), payout.toString());

    // Each holder collects with the proof the API would serve, through the web app's own claim code,
    // signed by their wallet. The first has no USDC account yet; claimAll creates it in the same approval.
    const web = await import("../../web/lib/anchor");
    for (const voter of voters) {
      const entry = tree.entries.find((item) => item.wallet === voter.publicKey.toBase58());
      assert.ok(entry);
      assert.equal((await keeper.claimedRounds(voter.publicKey.toBase58(), [1])).size, 0);
      const asVoter = new Program(program.idl, new AnchorProvider(connection, new Wallet(voter), { commitment: "confirmed" }));
      const signatures = await web.claimAll({
        program: asVoter,
        claimant: voter.publicKey,
        usdcMint,
        claims: [{ roundId: 1, amount: entry.share.toString(), proof: entry.proof.map((node) => Array.from(node)) }],
      });
      assert.equal(signatures.length, 1);
      const ata = getAssociatedTokenAddressSync(usdcMint, voter.publicKey);
      assert.equal(BigInt((await connection.getTokenAccountBalance(ata)).value.amount), entry.share);
      assert.deepEqual([...(await keeper.claimedRounds(voter.publicKey.toBase58(), [1, 2]))], [1], "only the claimed round reports as claimed");
    }
  });

  it(
    "weighs signed cards by the day's lowest balance and recovers from a crash between tally and execute",
    { skip: process.env.DATABASE_URL === testDb && testDb ? false : "TEST_DATABASE_URL (a test database) is not set" },
    async () => {
      const { prisma } = await import("../src/db");
      const live = await import("../src/live");
      const { program } = keeper.requireEngine();
      await prisma.$executeRawUnsafe('TRUNCATE "Round", "Voter" RESTART IDENTITY CASCADE');
      await prisma.round.create({
        data: {
          id: 2,
          status: "open",
          startTs: new Date(),
          endTs: new Date(Date.now() + 60_000),
          treasuryLamports: "0",
          dailyFeeLamports: "0",
          proposals: {
            create: [0, 1].map((index) => ({
              index,
              game: 0,
              sport: "nfl" as const,
              league: "nfl",
              leagueName: "NFL",
              eventSlug: "g",
              title: "A vs. B",
              conditionId: "ab".repeat(32),
              outcomeIndex: index,
              tokenId: String(index),
              team: index ? "B" : "A",
              teamAbbr: index ? "B" : "A",
              opponent: index ? "A" : "B",
              gameStart: new Date(Date.now() + 3_600_000),
              price: 0.5,
              polymarketUrl: "",
            })),
          },
        },
      });

      await program.methods
        .depositFees(new BN(LAMPORTS_PER_SOL))
        .accountsPartial({ payer: authority.publicKey, treasury: keeper.treasuryPda(program.programId), systemProgram: SystemProgram.programId })
        .rpc();
      // The bridge has issued a new Solana deposit address since the treasury was set up.
      // The keeper adopts it before opening, so the stake can't go to the stale one.
      const issued = Keypair.generate().publicKey.toBase58();
      const realFetch = globalThis.fetch;
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const target = new URL(String(input));
        if (target.hostname !== "bridge.polymarket.com") return realFetch(input, init);
        assert.equal(target.pathname, "/deposit");
        return Response.json({ address: { evm: "0x00000000000000000000000000000000000000bb", svm: issued } });
      }) as typeof fetch;
      try {
        await live.syncLiveRound(2);
      } finally {
        globalThis.fetch = realFetch;
      }
      assert.equal(await keeper.bridgeDepositOnChain(), issued);
      await live.syncLiveRound(2);
      const holders = await prisma.holderSnapshot.findMany({ where: { roundId: 2 } });
      assert.equal(holders.length, 2);
      assert.equal((await keeper.fetchOnChainRound(2))?.proposalCount, 2);

      // Both holders file signed cards through the real API: the whale (700) all-in on side 0, the other (300) on side 1.
      const app = (await import("../src/api")).createApp();
      for (const [position, voter] of voters.entries()) {
        const allocations = { [String(position)]: 100 };
        const signedAt = new Date().toISOString();
        const signature = Buffer.from(
          ed25519.sign(new TextEncoder().encode(ballotMessage({ roundId: 2, allocations, signedAt, site: "localhost:3000" })), voter.secretKey.slice(0, 32)),
        ).toString("base64");
        const response = await app.request("/ballot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ voter: voter.publicKey.toBase58(), allocations, signedAt, signature }),
        });
        assert.equal(response.status, 200, await response.clone().text());
      }
      const round = await prisma.round.findUniqueOrThrow({ where: { id: 2 }, include: { proposals: { orderBy: { index: "asc" } } } });
      assert.deepEqual(round.proposals.map((proposal) => proposal.crowd), [70, 30]);
      assert.match(round.sampleCommit, /^[0-9a-f]{64}$/, "the check schedule is committed at the open");
      const openingRoot = round.snapshotRoot;

      // The bigger holder moves 200 tokens away during the day.
      const whale = voters[0];
      const elsewhere = await getOrCreateAssociatedTokenAccount(connection, authority, governanceMintKey, Keypair.generate().publicKey);
      await transfer(
        connection,
        authority,
        getAssociatedTokenAddressSync(governanceMintKey, whale.publicKey),
        elsewhere.address,
        whale,
        200,
      );

      // The keeper takes the closing check and publishes final weights, then "crashes" right after posting the tally.
      await waitForClock(connection, (await keeper.fetchOnChainRound(2))!.endTs.toNumber());
      const checks = await import("../src/holders");
      const { readGovernanceBalances, snapshotTree } = await import("../src/solana/snapshot");
      assert.equal(await checks.takeClosingCheck(2, readGovernanceBalances), true);
      const finalRows = await prisma.holderSnapshot.findMany({ where: { roundId: 2 } });
      const weightOf = Object.fromEntries(finalRows.map((row) => [row.wallet, row.amount]));
      assert.equal(weightOf[whale.publicKey.toBase58()], "500", "weight follows the dip, read from the real token program");
      const final = snapshotTree(new Map(finalRows.map((row) => [row.wallet, BigInt(row.amount)])))!;
      await keeper.setSnapshotRootOnChain(2, final.root, final.supply);
      const cards = await prisma.card.findMany({ where: { roundId: 2 } });
      const root = cardsDigest(cards.map((card) => ({ voter: card.voter, message: card.message!, signature: card.signature! })));
      await keeper.recordTallyOnChain(2, [50_000n, 30_000n], 800n, root);
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const target = new URL(String(input));
        if (target.hostname !== "bridge.polymarket.com") return realFetch(input, init);
        return Response.json({ address: { evm: "0x00000000000000000000000000000000000000bb", svm: issued } });
      }) as typeof fetch;
      try {
        await live.executeLiveBook(await prisma.round.findUniqueOrThrow({ where: { id: 2 }, include: { proposals: true } }));
      } finally {
        globalThis.fetch = realFetch;
      }
      assert.equal(await connection.getBalance(new PublicKey(issued)), LAMPORTS_PER_SOL, "the stake went to the address the bridge issued");
      assert.notEqual((await prisma.round.findUniqueOrThrow({ where: { id: 2 } })).snapshotRoot, "");
      assert.notEqual(Buffer.from(final.root).toString("hex"), openingRoot, "final weights replaced the opening ones");

      const recorded = await prisma.round.findUniqueOrThrow({ where: { id: 2 }, include: { bets: true, execution: true } });
      assert.equal(recorded.status, "executed");
      assert.equal(recorded.cardsRoot, Buffer.from(root).toString("hex"), "the published root is recovered from chain");
      assert.equal(recorded.stakeLamports, String(LAMPORTS_PER_SOL));
      assert.deepEqual(recorded.bets.map((bet) => [bet.proposalIndex, bet.stakeLamports]), [[0, String(LAMPORTS_PER_SOL)]]);
      assert.equal(recorded.execution?.stage, "funding");
      await prisma.$disconnect();
    },
  );
});

async function waitForClock(connection: Connection, target: number) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const time = await connection.getBlockTime(await connection.getSlot());
    if (time !== null && time >= target) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`validator clock never reached ${target}`);
}
