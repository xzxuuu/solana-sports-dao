pub mod constants;
pub mod error;
pub mod instructions;
pub mod merkle;
pub mod state;

use anchor_lang::prelude::*;

use instructions::*;

declare_id!("AnPAy93SKwXmGTcZ6dWJpVkkhec6DbfydsF1ptrzPojw");

#[program]
pub mod dao_bet_engine {
    use super::*;

    pub fn initialize_treasury(
        ctx: Context<InitializeTreasury>,
        bet_bps: u16,
        max_bet_lamports: u64,
        round_duration: i64,
        polymarket_svm_deposit: Pubkey,
    ) -> Result<()> {
        instructions::admin::initialize_treasury(
            ctx,
            bet_bps,
            max_bet_lamports,
            round_duration,
            polymarket_svm_deposit,
        )
    }

    pub fn deposit_fees(ctx: Context<DepositFees>, amount: u64) -> Result<()> {
        instructions::admin::deposit_fees(ctx, amount)
    }

    pub fn set_bridge_deposit(ctx: Context<SetBridgeDeposit>, deposit: Pubkey) -> Result<()> {
        instructions::admin::set_bridge_deposit(ctx, deposit)
    }

    pub fn open_round(ctx: Context<OpenRound>, round_id: u64) -> Result<()> {
        instructions::round::open_round(ctx, round_id)
    }

    pub fn set_snapshot_root(
        ctx: Context<SetSnapshotRoot>,
        snapshot_root: [u8; 32],
        snapshot_supply: u64,
    ) -> Result<()> {
        instructions::round::set_snapshot_root(ctx, snapshot_root, snapshot_supply)
    }

    pub fn create_proposal(
        ctx: Context<CreateProposal>,
        condition_id: [u8; 32],
        outcome_index: u8,
    ) -> Result<()> {
        instructions::round::create_proposal(ctx, condition_id, outcome_index)
    }

    pub fn cast_vote(
        ctx: Context<CastVote>,
        round_id: u64,
        proposal_index: u8,
        weight: u64,
        proof: Vec<[u8; 32]>,
    ) -> Result<()> {
        instructions::vote::cast_vote(ctx, round_id, proposal_index, weight, proof)
    }

    pub fn execute_winning_bet(ctx: Context<ExecuteWinningBet>) -> Result<()> {
        instructions::settle::execute_winning_bet(ctx)
    }

    pub fn distribute_winnings(
        ctx: Context<DistributeWinnings>,
        won: bool,
        distribution_root: [u8; 32],
    ) -> Result<()> {
        instructions::settle::distribute_winnings(ctx, won, distribution_root)
    }

    pub fn claim_yield(
        ctx: Context<ClaimYield>,
        round_id: u64,
        amount: u64,
        proof: Vec<[u8; 32]>,
    ) -> Result<()> {
        instructions::settle::claim_yield(ctx, round_id, amount, proof)
    }
}
