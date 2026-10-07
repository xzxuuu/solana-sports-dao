use anchor_lang::prelude::*;
use anchor_spl::token::Token;

use crate::constants::{BALLOT_POINTS, MAX_PROPOSALS};
use crate::error::DaoError;
use crate::merkle::{leaf_hash, verify_proof};
use crate::state::{Proposal, Round, RoundStatus, Treasury, VoteRecord};

#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct CastVote<'info> {
    #[account(mut)]
    pub voter: Signer<'info>,
    #[account(seeds = [b"treasury"], bump = treasury.bump)]
    pub treasury: Account<'info, Treasury>,
    #[account(
        mut,
        seeds = [b"round", round_id.to_le_bytes().as_ref()],
        bump = round.bump
    )]
    pub round: Account<'info, Round>,
    #[account(
        init_if_needed,
        payer = voter,
        space = 8 + VoteRecord::INIT_SPACE,
        seeds = [b"vote", round_id.to_le_bytes().as_ref(), voter.key().as_ref()],
        bump
    )]
    pub vote_record: Account<'info, VoteRecord>,
    /// CHECK: Governance token account. Read only by `dev-voting` builds when the snapshot root is unset.
    pub voter_ata: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

/// Cast or replace a ballot.
///
/// `percents[i]` is the share of the voter's 100 points on proposal `i`; the
/// vector covers every proposal in the round and sums to 100. Remaining
/// accounts are the proposals whose points change (old or new percent above
/// zero), writable, in ascending index order.
pub fn cast_vote<'info>(
    ctx: Context<'_, '_, 'info, 'info, CastVote<'info>>,
    round_id: u64,
    percents: Vec<u8>,
    weight: u64,
    proof: Vec<[u8; 32]>,
) -> Result<()> {
    let treasury = &ctx.accounts.treasury;
    let round = &mut ctx.accounts.round;
    require!(round.id == round_id, DaoError::RoundNotOpen);
    require!(round.status == RoundStatus::Open, DaoError::RoundNotOpen);
    require!(round.onchain_ballots, DaoError::BallotsOffChain);
    require!(
        Clock::get()?.unix_timestamp < round.end_ts,
        DaoError::VotingClosed
    );
    require!(
        percents.len() == round.proposal_count as usize,
        DaoError::BadAllocation
    );
    let mut total_points: u64 = 0;
    for percent in &percents {
        require!(u64::from(*percent) <= BALLOT_POINTS, DaoError::BadAllocation);
        total_points += u64::from(*percent);
    }
    require!(total_points == BALLOT_POINTS, DaoError::BadAllocation);

    let voter_key = ctx.accounts.voter.key();
    let applied_weight = if round.snapshot_root == [0u8; 32] {
        live_balance_weight(&ctx.accounts.voter_ata, treasury.governance_mint, voter_key)?
    } else {
        require!(weight > 0, DaoError::ZeroWeight);
        let leaf = leaf_hash(&voter_key, weight);
        verify_proof(round.snapshot_root, leaf, &proof)?;
        weight
    };

    let record = &mut ctx.accounts.vote_record;
    let replacing = record.weight > 0;
    if replacing {
        require!(record.voter == voter_key, DaoError::BadProposalAccount);
        require!(record.round == round.id, DaoError::BadProposalAccount);
    }
    let old_weight = if replacing { record.weight } else { 0 };
    let old_percents = record.percents;

    let mut new_percents = [0u8; MAX_PROPOSALS as usize];
    new_percents[..percents.len()].copy_from_slice(&percents);

    // Every proposal whose tally moves must be present, exactly once, in order.
    let mut next_expected: usize = 0;
    let program_id = *ctx.program_id;
    let round_id_bytes = round.id.to_le_bytes();
    for info in ctx.remaining_accounts.iter() {
        let mut proposal: Account<'info, Proposal> = Account::try_from(info)?;
        let index = proposal.index as usize;
        require!(proposal.round == round.id, DaoError::BadProposalAccount);
        let (expected, _) = Pubkey::find_program_address(
            &[b"proposal", round_id_bytes.as_ref(), &[proposal.index]],
            &program_id,
        );
        require!(info.key() == expected, DaoError::BadProposalAccount);
        require!(index >= next_expected, DaoError::MissingProposal);
        for skipped in next_expected..index {
            require!(
                old_percents[skipped] == 0 && new_percents[skipped] == 0,
                DaoError::MissingProposal
            );
        }
        next_expected = index + 1;

        let removed = old_weight
            .checked_mul(u64::from(old_percents[index]))
            .ok_or(DaoError::ArithmeticOverflow)?;
        let added = applied_weight
            .checked_mul(u64::from(new_percents[index]))
            .ok_or(DaoError::ArithmeticOverflow)?;
        proposal.votes = proposal
            .votes
            .checked_sub(removed)
            .ok_or(DaoError::ArithmeticOverflow)?
            .checked_add(added)
            .ok_or(DaoError::ArithmeticOverflow)?;
        proposal.exit(&program_id)?;
    }
    for skipped in next_expected..(MAX_PROPOSALS as usize) {
        require!(
            old_percents[skipped] == 0 && new_percents[skipped] == 0,
            DaoError::MissingProposal
        );
    }

    round.total_vote_weight = round
        .total_vote_weight
        .checked_sub(old_weight)
        .ok_or(DaoError::ArithmeticOverflow)?
        .checked_add(applied_weight)
        .ok_or(DaoError::ArithmeticOverflow)?;

    record.round = round.id;
    record.voter = voter_key;
    record.weight = applied_weight;
    record.percents = new_percents;
    record.bump = ctx.bumps.vote_record;
    Ok(())
}

/// Local testing only: with no snapshot, weight is the voter's live token
/// balance. Tokens can move between wallets mid-round, so production builds
/// refuse to vote until `set_snapshot_root` has run.
#[cfg(feature = "dev-voting")]
fn live_balance_weight(ata: &UncheckedAccount, governance_mint: Pubkey, voter: Pubkey) -> Result<u64> {
    require!(ata.owner == &anchor_spl::token::ID, DaoError::BadTokenAccount);
    let data = ata.try_borrow_data()?;
    require!(data.len() >= 72, DaoError::BadTokenAccount);
    let mint = Pubkey::new_from_array(data[0..32].try_into().unwrap());
    let owner = Pubkey::new_from_array(data[32..64].try_into().unwrap());
    let amount = u64::from_le_bytes(data[64..72].try_into().unwrap());
    require!(mint == governance_mint, DaoError::BadTokenAccount);
    require!(owner == voter, DaoError::BadTokenAccount);
    require!(amount > 0, DaoError::ZeroWeight);
    Ok(amount)
}

#[cfg(not(feature = "dev-voting"))]
fn live_balance_weight(_ata: &UncheckedAccount, _governance_mint: Pubkey, _voter: Pubkey) -> Result<u64> {
    err!(DaoError::SnapshotMissing)
}
