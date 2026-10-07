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
    #[msg("a ballot must split exactly 100 points across this round's proposals")]
    BadAllocation,
    #[msg("every proposal the ballot adds or removes points from must be passed in index order")]
    MissingProposal,
    #[msg("game index is out of range")]
    BadGame,
    #[msg("proposal does not belong to this round")]
    BadProposalAccount,
    #[msg("round is not awaiting settlement")]
    NotExecuted,
    #[msg("round is not a settled win")]
    NotSettledWin,
    #[msg("payout is zero or more than the unassigned USDC in the dividend vault")]
    ZeroPayout,
    #[msg("bridge deposit address is missing or invalid")]
    InvalidDeposit,
    #[msg("arithmetic overflow")]
    ArithmeticOverflow,
    #[msg("voter token account does not match the governance mint")]
    BadTokenAccount,
    #[msg("this round has no holder snapshot yet, so votes can't be weighed")]
    SnapshotMissing,
    #[msg("this round already has a tally, from on-chain ballots or an earlier record_tally")]
    TallyLocked,
    #[msg("this round takes ballots on chain with cast_vote, not as signed cards")]
    BallotsOnChain,
    #[msg("this round takes signed cards through record_tally, not on-chain ballots")]
    BallotsOffChain,
    #[msg("the signed-card tally hasn't been posted yet")]
    TallyMissing,
}
