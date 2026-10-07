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
    /// Dividend-vault USDC already assigned to claim trees.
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

#[account]
#[derive(InitSpace)]
pub struct Round {
    pub id: u64,
    pub start_ts: i64,
    pub end_ts: i64,
    pub status: RoundStatus,
    /// Zero root means dev mode: vote weight is the live token balance.
    pub snapshot_root: [u8; 32],
    pub snapshot_supply: u64,
    pub proposal_count: u8,
    pub winning_index: u8,
    pub stake_lamports: u64,
    pub payout_usdc: u64,
    pub distribution_root: [u8; 32],
    /// `fee_cursor` copied at open. Stake is computed from later deposits above this line.
    pub fees_baseline: u64,
    pub total_vote_weight: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Proposal {
    pub round: u64,
    pub index: u8,
    pub condition_id: [u8; 32],
    pub outcome_index: u8,
    pub votes: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct VoteRecord {
    pub round: u64,
    pub voter: Pubkey,
    pub proposal_index: u8,
    pub weight: u64,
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
