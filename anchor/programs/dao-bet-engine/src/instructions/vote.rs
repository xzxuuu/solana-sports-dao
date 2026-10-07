use anchor_lang::prelude::*;
use anchor_spl::token::Token;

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
    #[account(mut)]
    pub proposal: Account<'info, Proposal>,
    #[account(mut)]
    pub previous_proposal: Option<Account<'info, Proposal>>,
    #[account(
        init_if_needed,
        payer = voter,
        space = 8 + VoteRecord::INIT_SPACE,
        seeds = [b"vote", round_id.to_le_bytes().as_ref(), voter.key().as_ref()],
        bump
    )]
    pub vote_record: Account<'info, VoteRecord>,
    /// CHECK: Governance token account. Read only when the snapshot root is unset.
    pub voter_ata: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn cast_vote(
    ctx: Context<CastVote>,
    round_id: u64,
    proposal_index: u8,
    weight: u64,
    proof: Vec<[u8; 32]>,
) -> Result<()> {
    let treasury = &ctx.accounts.treasury;
    let round = &mut ctx.accounts.round;
    require!(round.id == round_id, DaoError::RoundNotOpen);
    require!(round.status == RoundStatus::Open, DaoError::RoundNotOpen);
    require!(
        Clock::get()?.unix_timestamp < round.end_ts,
        DaoError::VotingClosed
    );

    let proposal = &mut ctx.accounts.proposal;
    require!(proposal.round == round.id, DaoError::BadProposalAccount);
    require!(proposal.index == proposal_index, DaoError::BadProposalAccount);

    let voter_key = ctx.accounts.voter.key();
    let applied_weight = if round.snapshot_root == [0u8; 32] {
        let ata = &ctx.accounts.voter_ata;
        require!(
            ata.owner == &anchor_spl::token::ID,
            DaoError::BadTokenAccount
        );
        let data = ata.try_borrow_data()?;
        require!(data.len() >= 72, DaoError::BadTokenAccount);
        let mint = Pubkey::new_from_array(data[0..32].try_into().unwrap());
        let owner = Pubkey::new_from_array(data[32..64].try_into().unwrap());
        let amount = u64::from_le_bytes(data[64..72].try_into().unwrap());
        drop(data);
        require!(mint == treasury.governance_mint, DaoError::BadTokenAccount);
        require!(owner == voter_key, DaoError::BadTokenAccount);
        require!(amount > 0, DaoError::ZeroWeight);
        amount
    } else {
        require!(weight > 0, DaoError::ZeroWeight);
        let leaf = leaf_hash(&voter_key, weight);
        verify_proof(round.snapshot_root, leaf, &proof)?;
        weight
    };

    let record = &mut ctx.accounts.vote_record;
    if record.weight > 0 {
        require!(record.voter == voter_key, DaoError::BadProposalAccount);
        require!(record.round == round.id, DaoError::BadProposalAccount);
        if record.proposal_index == proposal.index {
            proposal.votes = proposal
                .votes
                .checked_sub(record.weight)
                .ok_or(DaoError::ArithmeticOverflow)?;
        } else {
            let previous = ctx
                .accounts
                .previous_proposal
                .as_mut()
                .ok_or(DaoError::MissingPreviousProposal)?;
            require!(previous.round == round.id, DaoError::BadProposalAccount);
            require!(
                previous.index == record.proposal_index,
                DaoError::BadProposalAccount
            );
            previous.votes = previous
                .votes
                .checked_sub(record.weight)
                .ok_or(DaoError::ArithmeticOverflow)?;
        }
        round.total_vote_weight = round
            .total_vote_weight
            .checked_sub(record.weight)
            .ok_or(DaoError::ArithmeticOverflow)?;
    }

    proposal.votes = proposal
        .votes
        .checked_add(applied_weight)
        .ok_or(DaoError::ArithmeticOverflow)?;
    round.total_vote_weight = round
        .total_vote_weight
        .checked_add(applied_weight)
        .ok_or(DaoError::ArithmeticOverflow)?;

    record.round = round.id;
    record.voter = voter_key;
    record.proposal_index = proposal.index;
    record.weight = applied_weight;
    record.bump = ctx.bumps.vote_record;
    Ok(())
}
