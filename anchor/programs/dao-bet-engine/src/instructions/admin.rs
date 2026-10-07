use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::state::Treasury;

#[derive(Accounts)]
pub struct InitializeTreasury<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    pub governance_mint: Account<'info, Mint>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        init,
        payer = authority,
        space = 8 + Treasury::INIT_SPACE,
        seeds = [b"treasury"],
        bump
    )]
    pub treasury: Account<'info, Treasury>,
    /// CHECK: PDA that signs dividend USDC transfers. It holds no data.
    #[account(seeds = [b"dividend"], bump)]
    pub dividend_authority: UncheckedAccount<'info>,
    #[account(
        init,
        payer = authority,
        associated_token::mint = usdc_mint,
        associated_token::authority = dividend_authority
    )]
    pub dividend_vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn initialize_treasury(
    ctx: Context<InitializeTreasury>,
    bet_bps: u16,
    max_bet_lamports: u64,
    round_duration: i64,
    polymarket_svm_deposit: Pubkey,
) -> Result<()> {
    require!(bet_bps <= 10_000, crate::error::DaoError::BetBpsTooHigh);
    require!(round_duration > 0, crate::error::DaoError::BadDuration);
    require!(
        polymarket_svm_deposit != Pubkey::default(),
        crate::error::DaoError::InvalidDeposit
    );

    let treasury = &mut ctx.accounts.treasury;
    treasury.authority = ctx.accounts.authority.key();
    treasury.governance_mint = ctx.accounts.governance_mint.key();
    treasury.usdc_mint = ctx.accounts.usdc_mint.key();
    treasury.bet_bps = bet_bps;
    treasury.max_bet_lamports = max_bet_lamports;
    treasury.round_duration = round_duration;
    treasury.current_round = 0;
    treasury.polymarket_svm_deposit = polymarket_svm_deposit;
    treasury.accounted_dividend_usdc = 0;
    treasury.fee_cursor = 0;
    treasury.bump = ctx.bumps.treasury;
    treasury.dividend_bump = ctx.bumps.dividend_authority;
    Ok(())
}

#[derive(Accounts)]
pub struct DepositFees<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [b"treasury"], bump = treasury.bump)]
    pub treasury: Account<'info, Treasury>,
    pub system_program: Program<'info, System>,
}

pub fn deposit_fees(ctx: Context<DepositFees>, amount: u64) -> Result<()> {
    require!(amount > 0, crate::error::DaoError::ZeroWeight);
    let ix = anchor_lang::solana_program::system_instruction::transfer(
        &ctx.accounts.payer.key(),
        &ctx.accounts.treasury.key(),
        amount,
    );
    anchor_lang::solana_program::program::invoke(
        &ix,
        &[
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.treasury.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
        ],
    )?;
    Ok(())
}

#[derive(Accounts)]
pub struct SetBridgeDeposit<'info> {
    pub authority: Signer<'info>,
    #[account(mut, seeds = [b"treasury"], bump = treasury.bump, has_one = authority)]
    pub treasury: Account<'info, Treasury>,
}

pub fn set_bridge_deposit(ctx: Context<SetBridgeDeposit>, deposit: Pubkey) -> Result<()> {
    require!(
        deposit != Pubkey::default() && deposit != ctx.accounts.treasury.key(),
        crate::error::DaoError::InvalidDeposit
    );
    ctx.accounts.treasury.polymarket_svm_deposit = deposit;
    Ok(())
}
