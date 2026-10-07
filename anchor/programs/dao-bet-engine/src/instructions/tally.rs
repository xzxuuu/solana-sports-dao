use anchor_lang::prelude::*;

use crate::constants::BALLOT_POINTS;
use crate::error::DaoError;
use crate::state::{Proposal, Round, RoundStatus, Treasury};

#[derive(Accounts)]
pub struct RecordTally<'info> {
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

/// Post the tally of signed, off-chain cards once the form has locked.
///
/// `votes[i]` is the sum over cards of snapshot weight times the points that
/// card gave proposal `i`; every card spends exactly 100 points, so the votes
/// must add up to `total_weight * 100`. `cards_root` commits to the published
/// set of signed cards so anyone can recompute this tally. A day with no cards
/// posts an empty tally (zero weight, zero votes). Remaining accounts
/// are every proposal in index order, writable. Afterwards `execute_book`
/// applies the same rule it applies to on-chain ballots.
pub fn record_tally<'info>(
    ctx: Context<'_, '_, 'info, 'info, RecordTally<'info>>,
    votes: Vec<u64>,
    total_weight: u64,
    cards_root: [u8; 32],
) -> Result<()> {
    let round = &mut ctx.accounts.round;
    require!(round.id == ctx.accounts.treasury.current_round, DaoError::RoundNotOpen);
    require!(round.status == RoundStatus::Open, DaoError::RoundNotOpen);
    require!(Clock::get()?.unix_timestamp >= round.end_ts, DaoError::RoundNotEnded);
    require!(!round.onchain_ballots, DaoError::BallotsOnChain);
    // One tally per round.
    require!(!round.tallied && round.total_vote_weight == 0, DaoError::TallyLocked);
    require!(votes.len() == round.proposal_count as usize, DaoError::BadAllocation);
    require!(
        ctx.remaining_accounts.len() == round.proposal_count as usize,
        DaoError::BadProposalAccount
    );

    let budget = (total_weight as u128)
        .checked_mul(BALLOT_POINTS as u128)
        .ok_or(DaoError::ArithmeticOverflow)?;
    let mut sum: u128 = 0;
    for vote in &votes {
        require!((*vote as u128) <= budget, DaoError::BadAllocation);
        sum += *vote as u128;
    }
    require!(sum == budget, DaoError::BadAllocation);

    let program_id = *ctx.program_id;
    let round_id_bytes = round.id.to_le_bytes();
    for (index, info) in ctx.remaining_accounts.iter().enumerate() {
        let mut proposal: Account<'info, Proposal> = Account::try_from(info)?;
        let (expected, _) = Pubkey::find_program_address(
            &[b"proposal", round_id_bytes.as_ref(), &[index as u8]],
            &program_id,
        );
        require!(info.key() == expected, DaoError::BadProposalAccount);
        require!(proposal.round == round.id, DaoError::BadProposalAccount);
        require!(proposal.index as usize == index, DaoError::BadProposalAccount);
        proposal.votes = votes[index];
        proposal.exit(&program_id)?;
    }

    round.total_vote_weight = total_weight;
    round.cards_root = cards_root;
    round.tallied = true;
    Ok(())
}
