use anchor_lang::prelude::*;

use crate::error::DaoError;
use crate::state::{Proposal, Round, RoundStatus, Treasury};

#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct OpenRound<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, seeds = [b"treasury"], bump = treasury.bump, has_one = authority)]
    pub treasury: Account<'info, Treasury>,
    #[account(
        init,
        payer = authority,
        space = 8 + Round::INIT_SPACE,
        seeds = [b"round", round_id.to_le_bytes().as_ref()],
        bump
    )]
    pub round: Account<'info, Round>,
    pub previous_round: Option<Account<'info, Round>>,
    pub system_program: Program<'info, System>,
}

pub fn open_round(ctx: Context<OpenRound>, round_id: u64, onchain_ballots: bool) -> Result<()> {
    let treasury = &ctx.accounts.treasury;
    require!(round_id == treasury.current_round + 1, DaoError::RoundStillActive);

    if treasury.current_round == 0 {
        require!(ctx.accounts.previous_round.is_none(), DaoError::RoundStillActive);
    } else {
        let previous = ctx
            .accounts
            .previous_round
            .as_ref()
            .ok_or(DaoError::RoundStillActive)?;
        require!(previous.id == treasury.current_round, DaoError::RoundStillActive);
        // The next form may open while yesterday's bets wait for their games.
        require!(previous.status != RoundStatus::Open, DaoError::RoundStillActive);
    }

    let now = Clock::get()?.unix_timestamp;
    let round = &mut ctx.accounts.round;
    round.id = round_id;
    round.start_ts = now;
    round.end_ts = now
        .checked_add(treasury.round_duration)
        .ok_or(DaoError::ArithmeticOverflow)?;
    round.status = RoundStatus::Open;
    round.snapshot_root = [0u8; 32];
    round.snapshot_supply = 0;
    round.proposal_count = 0;
    round.book = [Default::default(); 3];
    round.book_len = 0;
    round.stake_lamports = 0;
    round.payout_usdc = 0;
    round.claimed_usdc = 0;
    round.distribution_root = [0u8; 32];
    round.fees_baseline = treasury.fee_cursor;
    round.total_vote_weight = 0;
    round.cards_root = [0u8; 32];
    round.onchain_ballots = onchain_ballots;
    round.tallied = false;
    round.bump = ctx.bumps.round;

    ctx.accounts.treasury.current_round = round_id;
    Ok(())
}

#[derive(Accounts)]
pub struct SetSnapshotRoot<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [b"treasury"], bump = treasury.bump, has_one = authority)]
    pub treasury: Account<'info, Treasury>,
    #[account(
        mut,
        seeds = [b"round", round.id.to_le_bytes().as_ref()],
        bump = round.bump
    )]
    pub round: Account<'info, Round>,
}

/// Publish holder weights. The keeper sets them at the open and replaces them
/// with the final weights (each wallet's lowest balance across the day's
/// checks) after the close. Weights lock once any ballot or tally lands.
pub fn set_snapshot_root(
    ctx: Context<SetSnapshotRoot>,
    snapshot_root: [u8; 32],
    snapshot_supply: u64,
) -> Result<()> {
    let round = &mut ctx.accounts.round;
    require!(round.id == ctx.accounts.treasury.current_round, DaoError::RoundNotOpen);
    require!(round.status == RoundStatus::Open, DaoError::RoundNotOpen);
    require!(round.total_vote_weight == 0 && !round.tallied, DaoError::SnapshotLocked);
    round.snapshot_root = snapshot_root;
    round.snapshot_supply = snapshot_supply;
    Ok(())
}

#[derive(Accounts)]
#[instruction(condition_id: [u8; 32], outcome_index: u8, game: u8)]
pub struct CreateProposal<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(seeds = [b"treasury"], bump = treasury.bump, has_one = authority)]
    pub treasury: Account<'info, Treasury>,
    #[account(
        mut,
        seeds = [b"round", round.id.to_le_bytes().as_ref()],
        bump = round.bump
    )]
    pub round: Account<'info, Round>,
    #[account(
        init,
        payer = authority,
        space = 8 + Proposal::INIT_SPACE,
        seeds = [b"proposal", round.id.to_le_bytes().as_ref(), &[round.proposal_count]],
        bump
    )]
    pub proposal: Account<'info, Proposal>,
    pub system_program: Program<'info, System>,
}

pub fn create_proposal(
    ctx: Context<CreateProposal>,
    condition_id: [u8; 32],
    outcome_index: u8,
    game: u8,
) -> Result<()> {
    require!(game < crate::constants::MAX_GAMES, DaoError::BadGame);
    let round = &mut ctx.accounts.round;
    require!(round.id == ctx.accounts.treasury.current_round, DaoError::RoundNotOpen);
    require!(round.status == RoundStatus::Open, DaoError::RoundNotOpen);
    require!(
        Clock::get()?.unix_timestamp < round.end_ts,
        DaoError::VotingClosed
    );
    require!(
        round.proposal_count < crate::constants::MAX_PROPOSALS,
        DaoError::TooManyProposals
    );

    let index = round.proposal_count;
    let proposal = &mut ctx.accounts.proposal;
    proposal.round = round.id;
    proposal.index = index;
    proposal.game = game;
    proposal.condition_id = condition_id;
    proposal.outcome_index = outcome_index;
    proposal.votes = 0;
    proposal.bump = ctx.bumps.proposal;
    round.proposal_count = index
        .checked_add(1)
        .ok_or(DaoError::ArithmeticOverflow)?;
    Ok(())
}
