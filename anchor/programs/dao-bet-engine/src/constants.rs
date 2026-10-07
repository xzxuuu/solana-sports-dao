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

pub const MAX_PROPOSALS: u8 = 8;
pub const MAX_PROOF_NODES: usize = 32;
pub const BPS_DENOMINATOR: u128 = 10_000;
pub const NO_WINNER: u8 = u8::MAX;
