use anchor_lang::prelude::*;

#[constant]
pub const TREASURY_SEED: &[u8] = b"treasury";

#[constant]
pub const DIVIDEND_SEED: &[u8] = b"dividend";

#[constant]
pub const ROUND_SEED: &[u8] = b"round";

#[constant]
pub const PROPOSAL_SEED: &[u8] = b"proposal";

#[constant]
pub const VOTE_SEED: &[u8] = b"vote";

#[constant]
pub const CLAIM_SEED: &[u8] = b"claim";

/// Games on one slate. Each game has two sides, so a round holds up to 16 proposals.
pub const MAX_GAMES: u8 = 8;
pub const MAX_PROPOSALS: u8 = MAX_GAMES * 2;
pub const MAX_PROOF_NODES: usize = 32;
pub const BPS_DENOMINATOR: u128 = 10_000;
/// A ballot splits exactly this many points across the slate.
pub const BALLOT_POINTS: u64 = 100;
/// A side the crowd backs with less than this share of everyone's points gets no stake.
pub const CONVICTION_FLOOR: u64 = 15;
/// The daily stake is split across at most this many sides.
pub const MAX_FILLED_LINES: usize = 3;
/// In signed-card rounds, how long after the close anyone may cancel a round whose
/// tally never arrived, so a dead keeper can't hold the treasury forever.
pub const TALLY_GRACE_SECONDS: i64 = 6 * 60 * 60;
