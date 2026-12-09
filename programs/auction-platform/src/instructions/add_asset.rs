use anchor_lang::prelude::*;

use crate::constants::{ASSET_SEED, MAX_DESCRIPTION_URI_LEN, VAULT_SEED};
use crate::error::AuctionError;
use crate::instructions::helpers::transfer_sol;
use crate::state::{Asset, AssetStatus, Auction};

#[derive(Accounts)]
#[instruction(asset_id: u64)]
pub struct AddAsset<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,
    #[account(
        mut,
        constraint = auction.seller == seller.key() @ AuctionError::NotAuctionSeller
    )]
    pub auction: Account<'info, Auction>,
    #[account(
        init,
        payer = seller,
        space = 8 + Asset::INIT_SPACE,
        seeds = [ASSET_SEED, auction.key().as_ref(), &asset_id.to_le_bytes()],
        bump
    )]
    pub asset: Account<'info, Asset>,
    #[account(
        mut,
        seeds = [VAULT_SEED, asset.key().as_ref()],
        bump
    )]
    pub vault: SystemAccount<'info>,
    pub clock: Sysvar<'info, Clock>,
    pub system_program: Program<'info, System>,
}

pub fn handle_add_asset(
    ctx: Context<AddAsset>,
    asset_id: u64,
    starting_price: u64,
    min_increment: u64,
    start_time: i64,
    end_time: i64,
    description_uri: String,
    description_hash: [u8; 32],
) -> Result<()> {
    require!(starting_price > 0, AuctionError::ZeroStartingPrice);
    require!(min_increment > 0, AuctionError::ZeroIncrement);
    require!(
        start_time >= ctx.accounts.clock.unix_timestamp,
        AuctionError::StartInPast
    );
    require!(end_time > start_time, AuctionError::InvalidTimeRange);
    require!(
        description_uri.len() <= MAX_DESCRIPTION_URI_LEN,
        AuctionError::UriTooLong
    );

    let rent_min = Rent::get()?.minimum_balance(0);
    let deficit = rent_min.saturating_sub(ctx.accounts.vault.lamports());
    if deficit > 0 {
        require!(
            ctx.accounts.seller.lamports() >= deficit,
            AuctionError::InsufficientFunds
        );
        transfer_sol(
            &ctx.accounts.seller.to_account_info(),
            &ctx.accounts.vault.to_account_info(),
            &ctx.accounts.system_program,
            deficit,
        )?;
    }

    let auction = &mut ctx.accounts.auction;
    auction.asset_count = auction
        .asset_count
        .checked_add(1)
        .ok_or(AuctionError::MathOverflow)?;

    let asset = &mut ctx.accounts.asset;
    asset.auction = auction.key();
    asset.asset_id = asset_id;
    asset.starting_price = starting_price;
    asset.min_increment = min_increment;
    asset.start_time = start_time;
    asset.end_time = end_time;
    asset.description_uri = description_uri;
    asset.description_hash = description_hash;
    asset.highest_bid = 0;
    asset.highest_bidder = None;
    asset.total_refundable = 0;
    asset.status = AssetStatus::Open;
    asset.winner = None;
    asset.vault_bump = ctx.bumps.vault;
    asset.bump = ctx.bumps.asset;
    Ok(())
}
