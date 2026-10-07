use anchor_lang::prelude::*;

#[error_code]
pub enum DaoError {
    #[msg("bet_bps cannot exceed 10000")]
    BetBpsTooHigh,
    #[msg("round duration must be positive")]
    BadDuration,
    #[msg("a round is still open or waiting for settlement")]
    RoundStillActive,
    #[msg("round is not open")]
    RoundNotOpen,
    #[msg("voting window has not ended")]
    RoundNotEnded,
    #[msg("voting window has ended")]
    VotingClosed,
    #[msg("snapshot cannot change after a vote is cast")]
    SnapshotLocked,
    #[msg("this round already has the maximum number of proposals")]
    TooManyProposals,
    #[msg("merkle proof did not match the snapshot root")]
    InvalidProof,
    #[msg("vote weight must be greater than zero")]
    ZeroWeight,
    #[msg("previous proposal account is required when changing votes")]
    MissingPreviousProposal,
    #[msg("proposal does not belong to this round")]
    BadProposalAccount,
    #[msg("round is not awaiting settlement")]
    NotExecuted,
    #[msg("round is not a settled win")]
    NotSettledWin,
    #[msg("no new USDC has arrived in the dividend vault")]
    ZeroPayout,
    #[msg("bridge deposit address is missing or invalid")]
    InvalidDeposit,
    #[msg("arithmetic overflow")]
    ArithmeticOverflow,
    #[msg("voter token account does not match the governance mint")]
    BadTokenAccount,
}
