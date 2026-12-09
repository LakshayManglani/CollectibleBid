use anchor_lang::prelude::*;

use crate::constants::MEMBER_SEED;
use crate::error::AuctionError;
use crate::instructions::helpers::transfer_sol;
use crate::state::{Group, Membership};

#[derive(Accounts)]
pub struct JoinGroup<'info> {
    #[account(
        mut,
        constraint = bidder.key() != group.seller @ AuctionError::SellerCannotJoinOwnGroup
    )]
    pub bidder: Signer<'info>,
    pub group: Account<'info, Group>,
    #[account(
        init,
        payer = bidder,
        space = 8 + Membership::INIT_SPACE,
        seeds = [MEMBER_SEED, group.key().as_ref(), bidder.key().as_ref()],
        bump
    )]
    pub membership: Account<'info, Membership>,
    pub system_program: Program<'info, System>,
}

pub fn handle_join_group(ctx: Context<JoinGroup>) -> Result<()> {
    let deposit = ctx.accounts.group.entry_deposit;
    require!(
        ctx.accounts.bidder.lamports() >= deposit,
        AuctionError::InsufficientFunds
    );

    transfer_sol(
        &ctx.accounts.bidder.to_account_info(),
        &ctx.accounts.membership.to_account_info(),
        &ctx.accounts.system_program,
        deposit,
    )?;

    let membership = &mut ctx.accounts.membership;
    membership.group = ctx.accounts.group.key();
    membership.bidder = ctx.accounts.bidder.key();
    membership.deposit = deposit;
    membership.bump = ctx.bumps.membership;
    Ok(())
}
