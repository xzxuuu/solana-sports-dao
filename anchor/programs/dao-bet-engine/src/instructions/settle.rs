use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

use crate::constants::BPS_DENOMINATOR;
use crate::error::DaoError;
use crate::merkle::{leaf_hash, verify_proof};
use crate::state::{ClaimRecord, Proposal, Round, RoundStatus, Treasury};

#[derive(Accounts)]
pub struct ExecuteWinningBet<'info> {
    #[account(mut, seeds = [b"treasury"], bump = treasury.bump)]
    pub treasury: Account<'info, Treasury>,
    #[account(
        mut,
        seeds = [b"round", round.id.to_le_bytes().as_ref()],
        bump = round.bump
    )]
    pub round: Account<'info, Round>,
    /// CHECK: Polymarket SVM deposit address stored on the treasury. Receives the stake.
    #[account(mut)]
    pub bridge_destination: UncheckedAccount<'info>,
}

pub fn execute_winning_bet(ctx: Context<ExecuteWinningBet>) -> Result<()> {
    let proposal_count = ctx.accounts.round.proposal_count;
    let round_id = ctx.accounts.round.id;
    let end_ts = ctx.accounts.round.end_ts;
    let fees_baseline = ctx.accounts.round.fees_baseline;
    let status = ctx.accounts.round.status;
    let current_round = ctx.accounts.treasury.current_round;
    let bet_bps = ctx.accounts.treasury.bet_bps;
    let max_bet = ctx.accounts.treasury.max_bet_lamports;
    let deposit = ctx.accounts.treasury.polymarket_svm_deposit;

    require!(round_id == current_round, DaoError::RoundNotOpen);
    require!(status == RoundStatus::Open, DaoError::RoundNotOpen);
    require!(
        Clock::get()?.unix_timestamp >= end_ts,
        DaoError::RoundNotEnded
    );
    require!(
        ctx.remaining_accounts.len() == proposal_count as usize,
        DaoError::BadProposalAccount
    );

    let mut best_votes: u64 = 0;
    let mut winner: Option<u8> = None;
    let mut tie = false;
    let program_id = *ctx.program_id;
    let round_id_bytes = round_id.to_le_bytes();

    for index in 0..proposal_count {
        let info = &ctx.remaining_accounts[index as usize];
        let (expected, _) = Pubkey::find_program_address(
            &[b"proposal", round_id_bytes.as_ref(), &[index]],
            &program_id,
        );
        require!(info.key() == expected, DaoError::BadProposalAccount);
        require!(info.owner == &program_id, DaoError::BadProposalAccount);
        let data = info.try_borrow_data()?;
        let mut slice: &[u8] = &data;
        let proposal = Proposal::try_deserialize(&mut slice)?;
        require!(proposal.round == round_id, DaoError::BadProposalAccount);
        require!(proposal.index == index, DaoError::BadProposalAccount);
        let votes = proposal.votes;
        drop(data);

        if votes > best_votes {
            best_votes = votes;
            winner = Some(index);
            tie = false;
        } else if votes == best_votes && votes > 0 {
            tie = true;
        }
    }

    if tie || winner.is_none() || best_votes == 0 {
        let round = &mut ctx.accounts.round;
        round.status = RoundStatus::Cancelled;
        round.winning_index = crate::constants::NO_WINNER;
        round.stake_lamports = 0;
        msg!("round {} cancelled", round_id);
        return Ok(());
    }

    require!(deposit != Pubkey::default(), DaoError::InvalidDeposit);
    require!(
        ctx.accounts.bridge_destination.key() == deposit,
        DaoError::InvalidDeposit
    );
    require!(
        ctx.accounts.bridge_destination.key() != ctx.accounts.treasury.key(),
        DaoError::InvalidDeposit
    );

    let rent = Rent::get()?.minimum_balance(ctx.accounts.treasury.to_account_info().data_len());
    let liquid = ctx
        .accounts
        .treasury
        .to_account_info()
        .lamports()
        .saturating_sub(rent);
    let daily = liquid.saturating_sub(fees_baseline);
    let raw = (daily as u128)
        .checked_mul(bet_bps as u128)
        .ok_or(DaoError::ArithmeticOverflow)?
        / BPS_DENOMINATOR;
    let mut stake = u64::try_from(raw).map_err(|_| DaoError::ArithmeticOverflow)?;
    if stake > max_bet {
        stake = max_bet;
    }

    if stake == 0 {
        let round = &mut ctx.accounts.round;
        round.status = RoundStatus::Cancelled;
        round.winning_index = crate::constants::NO_WINNER;
        round.stake_lamports = 0;
        msg!("round {} cancelled with zero stake", round_id);
        return Ok(());
    }

    let treasury_ai = ctx.accounts.treasury.to_account_info();
    let dest_ai = ctx.accounts.bridge_destination.to_account_info();
    let treasury_lamports = treasury_ai.lamports();
    let dest_lamports = dest_ai.lamports();
    **treasury_ai.try_borrow_mut_lamports()? = treasury_lamports
        .checked_sub(stake)
        .ok_or(DaoError::ArithmeticOverflow)?;
    **dest_ai.try_borrow_mut_lamports()? = dest_lamports
        .checked_add(stake)
        .ok_or(DaoError::ArithmeticOverflow)?;

    let liquid_after = ctx
        .accounts
        .treasury
        .to_account_info()
        .lamports()
        .saturating_sub(rent);
    ctx.accounts.treasury.fee_cursor = liquid_after;

    let round = &mut ctx.accounts.round;
    round.winning_index = winner.unwrap();
    round.stake_lamports = stake;
    round.status = RoundStatus::Executed;
    msg!("round {} winner {} stake {}", round_id, winner.unwrap(), stake);
    Ok(())
}

#[derive(Accounts)]
pub struct DistributeWinnings<'info> {
    pub authority: Signer<'info>,
    #[account(mut, seeds = [b"treasury"], bump = treasury.bump, has_one = authority)]
    pub treasury: Account<'info, Treasury>,
    #[account(
        mut,
        seeds = [b"round", round.id.to_le_bytes().as_ref()],
        bump = round.bump
    )]
    pub round: Account<'info, Round>,
    #[account(
        associated_token::mint = usdc_mint,
        associated_token::authority = dividend_authority
    )]
    pub dividend_vault: Account<'info, TokenAccount>,
    /// CHECK: Dividend PDA derived in initialize.
    #[account(seeds = [b"dividend"], bump = treasury.dividend_bump)]
    pub dividend_authority: UncheckedAccount<'info>,
    pub usdc_mint: Account<'info, Mint>,
}

pub fn distribute_winnings(
    ctx: Context<DistributeWinnings>,
    won: bool,
    distribution_root: [u8; 32],
) -> Result<()> {
    let round = &mut ctx.accounts.round;
    require!(round.id == ctx.accounts.treasury.current_round, DaoError::NotExecuted);
    require!(round.status == RoundStatus::Executed, DaoError::NotExecuted);
    require!(
        ctx.accounts.usdc_mint.key() == ctx.accounts.treasury.usdc_mint,
        DaoError::BadTokenAccount
    );

    if won {
        let balance = ctx.accounts.dividend_vault.amount;
        let accounted = ctx.accounts.treasury.accounted_dividend_usdc;
        require!(balance > accounted, DaoError::ZeroPayout);
        let delta = balance
            .checked_sub(accounted)
            .ok_or(DaoError::ArithmeticOverflow)?;
        require!(distribution_root != [0u8; 32], DaoError::InvalidProof);
        round.payout_usdc = delta;
        round.distribution_root = distribution_root;
        round.status = RoundStatus::SettledWin;
        ctx.accounts.treasury.accounted_dividend_usdc = balance;
    } else {
        round.payout_usdc = 0;
        round.distribution_root = [0u8; 32];
        round.status = RoundStatus::SettledLoss;
    }
    Ok(())
}

#[derive(Accounts)]
#[instruction(round_id: u64)]
pub struct ClaimYield<'info> {
    #[account(mut)]
    pub claimant: Signer<'info>,
    #[account(seeds = [b"treasury"], bump = treasury.bump)]
    pub treasury: Account<'info, Treasury>,
    #[account(
        seeds = [b"round", round_id.to_le_bytes().as_ref()],
        bump = round.bump
    )]
    pub round: Account<'info, Round>,
    #[account(
        init,
        payer = claimant,
        space = 8 + ClaimRecord::INIT_SPACE,
        seeds = [b"claim", round_id.to_le_bytes().as_ref(), claimant.key().as_ref()],
        bump
    )]
    pub claim_record: Account<'info, ClaimRecord>,
    /// CHECK: Signs the USDC transfer out of the dividend vault.
    #[account(seeds = [b"dividend"], bump = treasury.dividend_bump)]
    pub dividend_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        associated_token::mint = usdc_mint,
        associated_token::authority = dividend_authority
    )]
    pub dividend_vault: Account<'info, TokenAccount>,
    #[account(
        mut,
        associated_token::mint = usdc_mint,
        associated_token::authority = claimant
    )]
    pub claimant_ata: Account<'info, TokenAccount>,
    pub usdc_mint: Account<'info, Mint>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn claim_yield(
    ctx: Context<ClaimYield>,
    round_id: u64,
    amount: u64,
    proof: Vec<[u8; 32]>,
) -> Result<()> {
    let round = &ctx.accounts.round;
    require!(round.id == round_id, DaoError::NotSettledWin);
    require!(round.status == RoundStatus::SettledWin, DaoError::NotSettledWin);
    require!(amount > 0, DaoError::ZeroPayout);
    require!(
        ctx.accounts.usdc_mint.key() == ctx.accounts.treasury.usdc_mint,
        DaoError::BadTokenAccount
    );

    let claimant = ctx.accounts.claimant.key();
    let leaf = leaf_hash(&claimant, amount);
    verify_proof(round.distribution_root, leaf, &proof)?;

    let bump = ctx.accounts.treasury.dividend_bump;
    let seeds: &[&[u8]] = &[b"dividend", &[bump]];
    let signer = &[seeds];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.dividend_vault.to_account_info(),
                to: ctx.accounts.claimant_ata.to_account_info(),
                authority: ctx.accounts.dividend_authority.to_account_info(),
            },
            signer,
        ),
        amount,
    )?;

    let record = &mut ctx.accounts.claim_record;
    record.round = round.id;
    record.claimant = claimant;
    record.amount = amount;
    record.bump = ctx.bumps.claim_record;
    Ok(())
}
