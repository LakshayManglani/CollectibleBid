use anchor_lang::prelude::*;

use crate::constants::{BID_SEED, VAULT_SEED};
use crate::error::AuctionError;
use crate::instructions::helpers::transfer_from_vault;
use crate::state::{Asset, Bid};

#[derive(Accounts)]
pub struct WithdrawRefund<'info> {
    #[account(mut)]
    pub bidder: Signer<'info>,
    #[account(mut)]
    pub asset: Account<'info, Asset>,
    #[account(
        mut,
        seeds = [VAULT_SEED, asset.key().as_ref()],
        bump = asset.vault_bump
    )]
    pub vault: SystemAccount<'info>,
    #[account(
        mut,
        close = bidder,
        seeds = [BID_SEED, asset.key().as_ref(), bidder.key().as_ref()],
        bump = bid.bump,
        constraint = bid.asset == asset.key(),
        constraint = bid.bidder == bidder.key() @ AuctionError::NotBidOwner
    )]
    pub bid: Account<'info, Bid>,
    pub system_program: Program<'info, System>,
}

pub fn handle_withdraw_refund(ctx: Context<WithdrawRefund>) -> Result<()> {
    let refund = ctx.accounts.bid.refundable;
    require!(refund > 0, AuctionError::NothingRefundable);
    require!(ctx.accounts.bid.locked == 0, AuctionError::NothingRefundable);

    let asset_key = ctx.accounts.asset.key();
    let vault_bump = ctx.accounts.asset.vault_bump;

    transfer_from_vault(
        &ctx.accounts.vault,
        &ctx.accounts.bidder.to_account_info(),
        &ctx.accounts.system_program,
        &asset_key,
        vault_bump,
        refund,
    )?;

    let asset = &mut ctx.accounts.asset;
    asset.total_refundable = asset
        .total_refundable
        .checked_sub(refund)
        .ok_or(AuctionError::MathOverflow)?;

    ctx.accounts.bid.refundable = 0;
    Ok(())
}
