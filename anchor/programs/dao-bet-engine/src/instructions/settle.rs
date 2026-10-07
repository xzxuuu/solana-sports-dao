use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

use crate::constants::{BPS_DENOMINATOR, CONVICTION_FLOOR, MAX_FILLED_LINES, MAX_GAMES, TALLY_GRACE_SECONDS};
use crate::error::DaoError;
use crate::merkle::{leaf_hash, verify_proof};
use crate::state::{BookLine, ClaimRecord, Proposal, Round, RoundStatus, Treasury};

#[derive(Accounts)]
pub struct ExecuteBook<'info> {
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

#[derive(Clone, Copy)]
struct Candidate {
    index: u8,
    votes: u64,
}

/// Close the form and fund the book. Remaining accounts are every proposal in
/// the round, in index order. Mirrors `buildBook` in `packages/shared`:
/// per game keep the side with more votes (an exact tie skips the game), drop
/// sides under the conviction floor, keep the strongest three, and split the
/// stake in proportion to their votes.
pub fn execute_book(ctx: Context<ExecuteBook>) -> Result<()> {
    let proposal_count = ctx.accounts.round.proposal_count;
    let round_id = ctx.accounts.round.id;
    let end_ts = ctx.accounts.round.end_ts;
    let fees_baseline = ctx.accounts.round.fees_baseline;
    let status = ctx.accounts.round.status;
    let total_weight = ctx.accounts.round.total_vote_weight;
    let onchain_ballots = ctx.accounts.round.onchain_ballots;
    let tallied = ctx.accounts.round.tallied;
    let current_round = ctx.accounts.treasury.current_round;
    let bet_bps = ctx.accounts.treasury.bet_bps;
    let max_bet = ctx.accounts.treasury.max_bet_lamports;
    let deposit = ctx.accounts.treasury.polymarket_svm_deposit;

    require!(round_id == current_round, DaoError::RoundNotOpen);
    require!(status == RoundStatus::Open, DaoError::RoundNotOpen);
    let now = Clock::get()?.unix_timestamp;
    require!(now >= end_ts, DaoError::RoundNotEnded);
    // Signed-card rounds wait for their tally, so nobody can race the keeper and
    // cancel the day by executing an empty round. After the grace period anyone
    // may, so a dead keeper can't hold the treasury.
    if !onchain_ballots {
        let grace_over = now >= end_ts.checked_add(TALLY_GRACE_SECONDS).ok_or(DaoError::ArithmeticOverflow)?;
        require!(tallied || grace_over, DaoError::TallyMissing);
    }
    require!(
        ctx.remaining_accounts.len() == proposal_count as usize,
        DaoError::BadProposalAccount
    );

    // Per game: the leading side, and whether another side matched it exactly.
    let mut leaders: [Option<Candidate>; MAX_GAMES as usize] = [None; MAX_GAMES as usize];
    let mut tied = [false; MAX_GAMES as usize];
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
        drop(data);
        require!(proposal.round == round_id, DaoError::BadProposalAccount);
        require!(proposal.index == index, DaoError::BadProposalAccount);
        let game = proposal.game as usize;
        require!(game < MAX_GAMES as usize, DaoError::BadGame);

        let candidate = Candidate { index, votes: proposal.votes };
        match leaders[game] {
            None => leaders[game] = Some(candidate),
            Some(current) if candidate.votes > current.votes => {
                leaders[game] = Some(candidate);
                tied[game] = false;
            }
            Some(current) if candidate.votes == current.votes => tied[game] = true,
            Some(_) => {}
        }
    }

    // crowd% = votes / total_weight, so crowd% >= floor  <=>  votes >= floor * total_weight.
    let floor = (total_weight as u128) * (CONVICTION_FLOOR as u128);
    let mut lines: Vec<Candidate> = Vec::with_capacity(MAX_GAMES as usize);
    for game in 0..(MAX_GAMES as usize) {
        if tied[game] {
            continue;
        }
        if let Some(candidate) = leaders[game] {
            if candidate.votes > 0 && (candidate.votes as u128) >= floor {
                lines.push(candidate);
            }
        }
    }
    lines.sort_by(|a, b| b.votes.cmp(&a.votes).then(a.index.cmp(&b.index)));
    lines.truncate(MAX_FILLED_LINES);

    if total_weight == 0 || lines.is_empty() {
        cancel(&mut ctx.accounts.round);
        msg!("round {} cancelled: no side cleared the floor", round_id);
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
        cancel(&mut ctx.accounts.round);
        msg!("round {} cancelled with zero stake", round_id);
        return Ok(());
    }

    // Proportional split; rounding dust goes to the strongest line.
    let line_votes: u128 = lines.iter().map(|line| line.votes as u128).sum();
    let mut book = [BookLine::default(); 3];
    let mut assigned: u64 = 0;
    for (slot, line) in lines.iter().enumerate() {
        let share = (stake as u128)
            .checked_mul(line.votes as u128)
            .ok_or(DaoError::ArithmeticOverflow)?
            / line_votes;
        let share = u64::try_from(share).map_err(|_| DaoError::ArithmeticOverflow)?;
        book[slot] = BookLine { proposal_index: line.index, stake_lamports: share };
        assigned = assigned.checked_add(share).ok_or(DaoError::ArithmeticOverflow)?;
    }
    book[0].stake_lamports = book[0]
        .stake_lamports
        .checked_add(stake - assigned)
        .ok_or(DaoError::ArithmeticOverflow)?;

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
    round.book = book;
    round.book_len = lines.len() as u8;
    round.stake_lamports = stake;
    round.status = RoundStatus::Executed;
    msg!("round {} funded {} lines with {} lamports", round_id, lines.len(), stake);
    Ok(())
}

fn cancel(round: &mut Round) {
    round.status = RoundStatus::Cancelled;
    round.book = [BookLine::default(); 3];
    round.book_len = 0;
    round.stake_lamports = 0;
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

/// Record what came back for an executed round. `payout_usdc` must already sit
/// in the dividend vault on top of every earlier round's unclaimed payout.
/// Rounds may settle in any order, so the next day can open while this one
/// waits for its games.
pub fn distribute_winnings(
    ctx: Context<DistributeWinnings>,
    payout_usdc: u64,
    distribution_root: [u8; 32],
) -> Result<()> {
    let round = &mut ctx.accounts.round;
    require!(round.status == RoundStatus::Executed, DaoError::NotExecuted);
    require!(
        ctx.accounts.usdc_mint.key() == ctx.accounts.treasury.usdc_mint,
        DaoError::BadTokenAccount
    );

    if payout_usdc > 0 {
        let balance = ctx.accounts.dividend_vault.amount;
        let accounted = ctx.accounts.treasury.accounted_dividend_usdc;
        let unaccounted = balance.saturating_sub(accounted);
        require!(payout_usdc <= unaccounted, DaoError::ZeroPayout);
        require!(distribution_root != [0u8; 32], DaoError::InvalidProof);
        round.payout_usdc = payout_usdc;
        round.distribution_root = distribution_root;
        round.status = RoundStatus::SettledWin;
        ctx.accounts.treasury.accounted_dividend_usdc = accounted
            .checked_add(payout_usdc)
            .ok_or(DaoError::ArithmeticOverflow)?;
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
    #[account(mut, seeds = [b"treasury"], bump = treasury.bump)]
    pub treasury: Account<'info, Treasury>,
    #[account(
        mut,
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
    let round = &mut ctx.accounts.round;
    require!(round.id == round_id, DaoError::NotSettledWin);
    require!(round.status == RoundStatus::SettledWin, DaoError::NotSettledWin);
    require!(amount > 0, DaoError::ZeroPayout);
    // A bad distribution root can never pay out more than the round brought in.
    round.claimed_usdc = round
        .claimed_usdc
        .checked_add(amount)
        .ok_or(DaoError::ArithmeticOverflow)?;
    require!(round.claimed_usdc <= round.payout_usdc, DaoError::ZeroPayout);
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

    let treasury = &mut ctx.accounts.treasury;
    treasury.accounted_dividend_usdc = treasury
        .accounted_dividend_usdc
        .checked_sub(amount)
        .ok_or(DaoError::ArithmeticOverflow)?;

    let record = &mut ctx.accounts.claim_record;
    record.round = round_id;
    record.claimant = claimant;
    record.amount = amount;
    record.bump = ctx.bumps.claim_record;
    Ok(())
}
