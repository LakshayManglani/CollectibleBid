use anchor_lang::prelude::*;

use crate::constants::VAULT_SEED;
use crate::error::AuctionError;
use crate::instructions::helpers::transfer_from_vault;
use crate::state::{Asset, AssetStatus, Auction};

#[derive(Accounts)]
pub struct CloseSettledAsset<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,
    #[account(
        constraint = auction.seller == seller.key() @ AuctionError::NotAuctionSeller
    )]
    pub auction: Account<'info, Auction>,
    #[account(
        mut,
        close = seller,
        constraint = asset.auction == auction.key() @ AuctionError::AuctionMismatch,
        constraint = asset.status == AssetStatus::Settled @ AuctionError::AssetNotSettled,
        constraint = asset.total_refundable == 0 @ AuctionError::UnclaimedRefundsRemain
    )]
    pub asset: Account<'info, Asset>,
    #[account(
        mut,
        seeds = [VAULT_SEED, asset.key().as_ref()],
        bump = asset.vault_bump
    )]
    pub vault: SystemAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_close_settled_asset(ctx: Context<CloseSettledAsset>) -> Result<()> {
    let remaining = ctx.accounts.vault.lamports();
    let asset_key = ctx.accounts.asset.key();
    let vault_bump = ctx.accounts.asset.vault_bump;

    transfer_from_vault(
        &ctx.accounts.vault,
        &ctx.accounts.seller.to_account_info(),
        &ctx.accounts.system_program,
        &asset_key,
        vault_bump,
        remaining,
    )
}
