use anchor_lang::prelude::*;

use crate::constants::{BID_SEED, MEMBER_SEED, VAULT_SEED};
use crate::error::AuctionError;
use crate::instructions::helpers::transfer_sol;
use crate::state::{Asset, AssetStatus, Auction, Bid, Membership, Visibility};

#[derive(Accounts)]
pub struct PlaceBid<'info> {
    #[account(mut)]
    pub bidder: Signer<'info>,
    #[account(
        constraint = auction.key() == asset.auction @ AuctionError::AuctionMismatch
    )]
    pub auction: Account<'info, Auction>,
    #[account(mut)]
    pub asset: Account<'info, Asset>,
    #[account(
        mut,
        seeds = [VAULT_SEED, asset.key().as_ref()],
        bump = asset.vault_bump
    )]
    pub vault: SystemAccount<'info>,
    #[account(
        init_if_needed,
        payer = bidder,
        space = 8 + Bid::INIT_SPACE,
        seeds = [BID_SEED, asset.key().as_ref(), bidder.key().as_ref()],
        bump
    )]
    pub bid: Account<'info, Bid>,
    #[account(mut, dup)]
    pub previous_bid: Option<Account<'info, Bid>>,
    pub membership: Option<Account<'info, Membership>>,
    pub clock: Sysvar<'info, Clock>,
    pub system_program: Program<'info, System>,
}

pub fn handle_place_bid(ctx: Context<PlaceBid>, target_bid: u64) -> Result<()> {
    let now = ctx.accounts.clock.unix_timestamp;
    let bidder_key = ctx.accounts.bidder.key();
    let asset = &mut ctx.accounts.asset;
    let auction = &ctx.accounts.auction;

    require!(asset.status == AssetStatus::Open, AuctionError::BiddingEnded);
    require!(now >= asset.start_time, AuctionError::BidNotStarted);
    require!(now < asset.end_time, AuctionError::BiddingEnded);
    require!(bidder_key != auction.seller, AuctionError::SellerCannotBid);
    require!(
        asset.highest_bidder != Some(bidder_key),
        AuctionError::AlreadyHighestBidder
    );

    if auction.visibility == Visibility::GroupGated {
        let group_key = auction.group.ok_or(AuctionError::GroupRequired)?;
        let membership = ctx
            .accounts
            .membership
            .as_ref()
            .ok_or(AuctionError::NotGroupMember)?;
        require_keys_eq!(
            membership.group,
            group_key,
            AuctionError::NotGroupMember
        );
        require_keys_eq!(
            membership.bidder,
            bidder_key,
            AuctionError::NotGroupMember
        );
        let (expected_member, _) = Pubkey::find_program_address(
            &[MEMBER_SEED, group_key.as_ref(), bidder_key.as_ref()],
            ctx.program_id,
        );
        require_keys_eq!(
            membership.key(),
            expected_member,
            AuctionError::NotGroupMember
        );
    }

    if asset.highest_bidder.is_none() {
        require!(
            target_bid >= asset.starting_price,
            AuctionError::BelowStartingPrice
        );
    } else {
        let min_next = asset
            .highest_bid
            .checked_add(asset.min_increment)
            .ok_or(AuctionError::MathOverflow)?;
        require!(target_bid >= min_next, AuctionError::BelowMinIncrement);
    }

    let bid = &mut ctx.accounts.bid;
    if bid.asset == Pubkey::default() {
        bid.asset = asset.key();
        bid.bidder = bidder_key;
        bid.bump = ctx.bumps.bid;
    } else {
        require_keys_eq!(bid.asset, asset.key(), AuctionError::NotBidOwner);
        require_keys_eq!(bid.bidder, bidder_key, AuctionError::NotBidOwner);
    }

    let existing_refund = bid.refundable;
    let delta = target_bid
        .checked_sub(existing_refund)
        .ok_or(AuctionError::MathOverflow)?;

    require!(
        ctx.accounts.bidder.lamports() >= delta,
        AuctionError::InsufficientFunds
    );

    transfer_sol(
        &ctx.accounts.bidder.to_account_info(),
        &ctx.accounts.vault.to_account_info(),
        &ctx.accounts.system_program,
        delta,
    )?;

    let mut next_total_refundable = asset
        .total_refundable
        .checked_sub(existing_refund)
        .ok_or(AuctionError::MathOverflow)?;

    if let Some(prev_key) = asset.highest_bidder {
        let prev_bid = ctx
            .accounts
            .previous_bid
            .as_mut()
            .ok_or(AuctionError::InvalidPreviousBid)?;
        require_keys_eq!(
            prev_bid.asset,
            asset.key(),
            AuctionError::InvalidPreviousBid
        );
        require_keys_eq!(
            prev_bid.bidder,
            prev_key,
            AuctionError::InvalidPreviousBid
        );
        let (expected_prev, _) = Pubkey::find_program_address(
            &[BID_SEED, asset.key().as_ref(), prev_key.as_ref()],
            ctx.program_id,
        );
        require_keys_eq!(
            prev_bid.key(),
            expected_prev,
            AuctionError::InvalidPreviousBid
        );

        let prev_locked = prev_bid.locked;
        prev_bid.refundable = prev_bid
            .refundable
            .checked_add(prev_locked)
            .ok_or(AuctionError::MathOverflow)?;
        prev_bid.locked = 0;

        next_total_refundable = next_total_refundable
            .checked_add(prev_locked)
            .ok_or(AuctionError::MathOverflow)?;
    }

    bid.refundable = 0;
    bid.locked = target_bid;
    asset.total_refundable = next_total_refundable;
    asset.highest_bid = target_bid;
    asset.highest_bidder = Some(bidder_key);
    Ok(())
}
