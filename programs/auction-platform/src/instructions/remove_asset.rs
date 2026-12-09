use anchor_lang::prelude::*;

use crate::constants::VAULT_SEED;
use crate::error::AuctionError;
use crate::instructions::helpers::transfer_from_vault;
use crate::state::{Asset, AssetStatus, Auction};

#[derive(Accounts)]
pub struct RemoveAsset<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,
    #[account(
        mut,
        constraint = auction.seller == seller.key() @ AuctionError::NotAuctionSeller
    )]
    pub auction: Account<'info, Auction>,
    #[account(
        mut,
        close = seller,
        constraint = asset.auction == auction.key() @ AuctionError::AuctionMismatch,
        constraint = asset.status == AssetStatus::Open @ AuctionError::AlreadySettled,
        constraint = asset.highest_bidder.is_none() @ AuctionError::AssetHasBids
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

pub fn handle_remove_asset(ctx: Context<RemoveAsset>) -> Result<()> {
    let vault_lamports = ctx.accounts.vault.lamports();
    let asset_key = ctx.accounts.asset.key();
    let vault_bump = ctx.accounts.asset.vault_bump;

    transfer_from_vault(
        &ctx.accounts.vault,
        &ctx.accounts.seller.to_account_info(),
        &ctx.accounts.system_program,
        &asset_key,
        vault_bump,
        vault_lamports,
    )?;

    let auction = &mut ctx.accounts.auction;
    auction.asset_count = auction
        .asset_count
        .checked_sub(1)
        .ok_or(AuctionError::MathOverflow)?;
    Ok(())
}
