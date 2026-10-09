import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProposalView, RoundView, TreasuryDay } from "@dao-bet/shared";
import { projectCrowd, sameAllocations, totalPoints } from "../lib/book";
import { americanOdds, chance, conviction, dayNet, money, multiplier, priceMove, signed } from "../lib/format";
import { dayRows } from "../lib/treasuryDays";

function round(crowd: number[], voters: number): RoundView {
  return {
    roundId: 1,
    status: "open",
    startTs: "",
    endTs: "",
    roomShown: true,
    voters,
    crowdWeight: voters,
    sampleCommit: "",
    serverTime: "2026-10-08T12:00:00.000Z",
    treasuryLamports: "0",
    dailyFeeLamports: "0",
    solUsd: 0,
    stakeLamports: "0",
    stakeUsdc: "0",
    payoutUsdc: "0",
    carryUsdc: "0",
    bets: [],
    proposals: crowd.map((value, index) => ({ index, game: index >> 1, crowd: value }) as ProposalView),
  };
}

const crowdOf = (proposals: ProposalView[]) => proposals.map((proposal) => Math.round(proposal.crowd * 100) / 100);

describe("projectCrowd", () => {
  it("adds a first-time ballot as a new voter", () => {
    // One voter already put 100 on side 0.
    assert.deepEqual(crowdOf(projectCrowd(round([100, 0, 0, 0], 1), {}, { "2": 100 })), [50, 0, 50, 0]);
  });

  it("swaps a saved ballot for the edited one without adding a voter", () => {
    const current = round([60, 0, 40, 0], 2); // A: 0→100. B: 0→20, 2→80.
    assert.deepEqual(crowdOf(projectCrowd(current, { "0": 20, "2": 80 }, { "3": 100 })), [50, 0, 0, 50]);
  });

  it("removes you from the crowd when you clear a saved ballot", () => {
    assert.deepEqual(crowdOf(projectCrowd(round([60, 0, 40, 0], 2), { "0": 20, "2": 80 }, {})), [100, 0, 0, 0]);
  });

  it("matches the server when nothing changed", () => {
    const current = round([60, 0, 40, 0], 2);
    assert.deepEqual(crowdOf(projectCrowd(current, { "0": 20, "2": 80 }, { "0": 20, "2": 80 })), [60, 0, 40, 0]);
  });

  it("weighs your card by your balance once it's live", () => {
    // 300 tokens already all-in on side 0; you hold 100 and go all-in on side 2.
    const current = { ...round([100, 0, 0, 0], 1), crowdWeight: 300 };
    assert.deepEqual(crowdOf(projectCrowd(current, {}, { "2": 100 }, 100)), [75, 0, 25, 0]);
  });

  it("is all zeros with nobody in", () => {
    assert.deepEqual(crowdOf(projectCrowd(round([0, 0], 0), {}, {})), [0, 0]);
  });
});

describe("allocations", () => {
  it("sums and compares, treating missing keys as zero", () => {
    assert.equal(totalPoints({ "0": 40, "3": 60 }), 100);
    assert.ok(sameAllocations({ "0": 40, "1": 0 }, { "0": 40 }));
    assert.ok(!sameAllocations({ "0": 40 }, { "0": 45 }));
  });
});

describe("format", () => {
  it("prints money, signs, and odds the way the UI expects", () => {
    assert.equal(money(212.3576), "$212");
    assert.equal(money(42.5), "$42.50");
    assert.equal(money(-17.99), "−$17.99");
    assert.equal(money(106, { sign: true, cents: false }), "+$106");
    assert.equal(signed(-25.6), "−25.6");
    assert.equal(signed(0), "0.0");
    assert.equal(chance(0.645), "65%");
    assert.equal(multiplier(0.36), "2.8×");
    assert.equal(multiplier(0.64), "1.56×");
  });

  it("labels conviction by points", () => {
    assert.deepEqual([0, 10, 25, 50, 90, 100].map(conviction), ["Skip", "Hunch", "Like it", "Strong", "Lock", "All in"]);
  });
});

describe("odds", () => {
  it("prints sportsbook odds for favorites and underdogs", () => {
    assert.equal(americanOdds(0.64), "−178");
    assert.equal(americanOdds(0.25), "+300");
    assert.equal(americanOdds(0.5), "−100");
  });

  it("shows line movement in whole cents", () => {
    assert.equal(priceMove(0.58, 0.7), "▼12¢");
    assert.equal(priceMove(0.73, 0.7), "▲3¢");
    assert.equal(priceMove(0.702, 0.7), "");
  });
});

describe("dayNet", () => {
  it("counts refunds as money back, not a loss, on the same basis as the Net tile", () => {
    // A $60 line sits out and is refunded; a $40 line wins at 2.0x and pays $80 gross.
    const bets = [
      { status: "skipped", stakeUsdc: "60000000", payoutUsdc: "60000000" },
      { status: "won", stakeUsdc: "40000000", payoutUsdc: "80000000" },
    ];
    assert.equal(dayNet(bets), 40);
  });

  it("shows a losing day as the full stake, and leaves pending bets out", () => {
    assert.equal(dayNet([{ status: "lost", stakeUsdc: "100000000", payoutUsdc: "0" }]), -100);
    assert.equal(dayNet([{ status: "pending", stakeUsdc: "100000000", payoutUsdc: "0" }]), 0);
  });
});

describe("dayRows", () => {
  const day = (roundId: number, status: TreasuryDay["status"], stake: string, returned: string, pending = 0): TreasuryDay => ({
    roundId,
    endTs: "2026-10-09T16:00:00.000Z",
    status,
    stakeUsdc: stake,
    returnedUsdc: returned,
    lines: 1,
    won: 0,
    lost: 0,
    void: 0,
    skipped: 0,
    pending,
  });

  it("nets settled days, and leaves today's and in-play days running", () => {
    const rows = dayRows([
      day(1, "settled", "100000000", "0"),
      day(2, "executed", "100000000", "0", 1),
      day(3, "open", "120000000", "0"),
    ]);
    assert.deepEqual(rows.map((row) => [row.net, row.open]), [[-100, false], [-100, true], [-100, true]]);
  });

  it("keeps a single day's net, so the chart has a point to draw", () => {
    const [row] = dayRows([day(1, "open", "199000000", "0")]);
    assert.deepEqual([row.stake, row.back, row.net, row.open], [199, 0, 0, true]);
  });
});
