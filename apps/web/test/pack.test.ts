import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { packInstructions } from "../lib/anchor";

const payer = Keypair.generate().publicKey;
const program = Keypair.generate().publicKey;
const shared = Array.from({ length: 10 }, () => Keypair.generate().publicKey);

/** A claim-shaped instruction: the shared accounts, two of its own, and a proof of `nodes` hashes. */
function claim(nodes: number): TransactionInstruction {
  const own = [Keypair.generate().publicKey, Keypair.generate().publicKey];
  return new TransactionInstruction({
    programId: program,
    keys: [...shared, ...own].map((pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true })),
    data: Buffer.alloc(28 + nodes * 32),
  });
}

function size(transaction: ReturnType<typeof packInstructions>[number]) {
  transaction.feePayer = payer;
  transaction.recentBlockhash = PublicKey.default.toBase58();
  return transaction.serializeMessage().length + 65;
}

describe("packInstructions", () => {
  it("fits several small claims in one transaction", () => {
    const transactions = packInstructions([claim(1), claim(1), claim(1)], payer);
    assert.equal(transactions.length, 1);
  });

  it("splits large proofs so every transaction stays under the cap", () => {
    const claims = Array.from({ length: 5 }, () => claim(17));
    const leading = claim(0);
    const transactions = packInstructions(claims, payer, [leading]);
    assert.ok(transactions.length >= 3, `packed into ${transactions.length}`);
    for (const transaction of transactions) assert.ok(size(transaction) <= 1232, `size ${size(transaction)}`);
    // Every claim lands exactly once, in order, and the leading instruction only rides in the first transaction.
    const flat = transactions.flatMap((transaction) => transaction.instructions);
    assert.deepEqual(flat, [leading, ...claims]);
  });

  it("returns nothing when there is nothing to send", () => {
    assert.deepEqual(packInstructions([], payer, [claim(0)]), []);
  });
});
