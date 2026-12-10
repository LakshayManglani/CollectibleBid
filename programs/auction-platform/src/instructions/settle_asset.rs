use anchor_lang::prelude::*;

use crate::constants::{BID_SEED, VAULT_SEED};
use crate::error::AuctionError;
use crate::instructions::helpers::transfer_from_vault;
use crate::state::{Asset, AssetStatus, Auction, Bid};

#[derive(Accounts)]
pub struct SettleAsset<'info> {
    pub caller: Signer<'info>,
    #[account(
        constraint = auction.key() == asset.auction @ AuctionError::AuctionMismatch
    )]
    pub auction: Account<'info, Auction>,
    /// CHECK: Verified against `auction.seller` in constraint.
    #[account(
        mut,
        constraint = seller.key() == auction.seller @ AuctionError::WrongSeller
    )]
    pub seller: UncheckedAccount<'info>,
    #[account(mut)]
    pub asset: Account<'info, Asset>,
    #[account(
        mut,
        seeds = [VAULT_SEED, asset.key().as_ref()],
        bump = asset.vault_bump
    )]
    pub vault: SystemAccount<'info>,
    /// CHECK: Verified against `asset.highest_bidder` when a winner exists.
    #[account(mut)]
    pub winner: Option<UncheckedAccount<'info>>,
    #[account(mut)]
    pub winner_bid: Option<Account<'info, Bid>>,
    pub clock: Sysvar<'info, Clock>,
    pub system_program: Program<'info, System>,
}

pub fn handle_settle_asset(ctx: Context<SettleAsset>) -> Result<()> {
    let now = ctx.accounts.clock.unix_timestamp;
    let asset_key = ctx.accounts.asset.key();
    let asset = &mut ctx.accounts.asset;

    require!(asset.status == AssetStatus::Open, AuctionError::AlreadySettled);
    require!(now >= asset.end_time, AuctionError::NotYetEnded);

    asset.status = AssetStatus::Settled;

    if let Some(winner_key) = asset.highest_bidder {
        let winner_acc = ctx
            .accounts
            .winner
            .as_ref()
            .ok_or(AuctionError::InvalidWinnerAccounts)?;
        require_keys_eq!(
            winner_acc.key(),
            winner_key,
            AuctionError::InvalidWinnerAccounts
        );

        let winner_bid = ctx
            .accounts
            .winner_bid
            .as_mut()
            .ok_or(AuctionError::InvalidWinnerAccounts)?;
        require_keys_eq!(
            winner_bid.asset,
            asset_key,
            AuctionError::InvalidWinnerAccounts
        );
        require_keys_eq!(
            winner_bid.bidder,
            winner_key,
            AuctionError::InvalidWinnerAccounts
        );
        let (expected_bid, _) = Pubkey::find_program_address(
            &[BID_SEED, asset_key.as_ref(), winner_key.as_ref()],
            ctx.program_id,
        );
        require_keys_eq!(
            winner_bid.key(),
            expected_bid,
            AuctionError::InvalidWinnerAccounts
        );
        require!(
            winner_bid.refundable == 0,
            AuctionError::UnclaimedRefundsRemain
        );

        let payout = asset.highest_bid;
        let vault_bump = asset.vault_bump;
        asset.winner = Some(winner_key);

        transfer_from_vault(
            &ctx.accounts.vault,
            &ctx.accounts.seller.to_account_info(),
            &ctx.accounts.system_program,
            &asset_key,
            vault_bump,
            payout,
        )?;

        winner_bid.locked = 0;
        winner_bid.close(winner_acc.to_account_info())?;
    }

    Ok(())
}
