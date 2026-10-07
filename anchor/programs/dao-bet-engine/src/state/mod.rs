use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Treasury {
    pub authority: Pubkey,
    pub governance_mint: Pubkey,
    pub usdc_mint: Pubkey,
    /// Portion of SOL accumulated since the last successful bet that may be staked.
    pub bet_bps: u16,
    pub max_bet_lamports: u64,
    pub round_duration: i64,
    pub current_round: u64,
    /// Polymarket bridge SVM deposit address. SOL leaves the treasury only to this key.
    pub polymarket_svm_deposit: Pubkey,
    /// Dividend-vault USDC assigned to claim trees and not yet claimed.
    pub accounted_dividend_usdc: u64,
    /// Liquid lamports already reserved (excluded from the next daily stake).
    pub fee_cursor: u64,
    pub bump: u8,
    pub dividend_bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum RoundStatus {
    Open,
    Executed,
    SettledWin,
    SettledLoss,
    Cancelled,
}

/// One funded side of the day's book.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, PartialEq, Eq, InitSpace)]
pub struct BookLine {
    pub proposal_index: u8,
    pub stake_lamports: u64,
}

#[account]
#[derive(InitSpace)]
pub struct Round {
    pub id: u64,
    pub start_ts: i64,
    pub end_ts: i64,
    pub status: RoundStatus,
    /// Merkle root of holder weights. Zero means no snapshot yet: `cast_vote` refuses
    /// (or, in `dev-voting` builds, falls back to live balances).
    pub snapshot_root: [u8; 32],
    pub snapshot_supply: u64,
    pub proposal_count: u8,
    /// Sides funded by `execute_book`, strongest first. Only the first `book_len` are set.
    pub book: [BookLine; 3],
    pub book_len: u8,
    pub stake_lamports: u64,
    pub payout_usdc: u64,
    /// USDC already claimed against `distribution_root`. Never exceeds `payout_usdc`.
    pub claimed_usdc: u64,
    pub distribution_root: [u8; 32],
    /// `fee_cursor` copied at open. Stake is computed from later deposits above this line.
    pub fees_baseline: u64,
    /// Sum of every ballot's weight. A side's crowd share is `votes / total_vote_weight` percent.
    pub total_vote_weight: u64,
    /// SHA-256 over the published signed cards when the tally came from `record_tally`.
    /// All zeros when ballots were cast on chain with `cast_vote`.
    pub cards_root: [u8; 32],
    /// How this round takes ballots, fixed at open: `cast_vote` on chain, or signed
    /// cards posted by `record_tally`. Never both, so neither path can block the other.
    pub onchain_ballots: bool,
    /// Set once `record_tally` has posted the cards (even an empty tally).
    pub tallied: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Proposal {
    pub round: u64,
    pub index: u8,
    /// Both sides of one matchup share a game. The book funds at most one side per game.
    pub game: u8,
    pub condition_id: [u8; 32],
    pub outcome_index: u8,
    /// Sum over ballots of weight times the percent that ballot gave this side.
    pub votes: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct VoteRecord {
    pub round: u64,
    pub voter: Pubkey,
    pub weight: u64,
    /// Percent per proposal index. Sums to 100 once a ballot is cast.
    pub percents: [u8; 16],
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct ClaimRecord {
    pub round: u64,
    pub claimant: Pubkey,
    pub amount: u64,
    pub bump: u8,
}
