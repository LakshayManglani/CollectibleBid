use anchor_lang::prelude::*;

use crate::constants::AUCTION_SEED;
use crate::error::AuctionError;
use crate::state::{Auction, Group, Visibility};

#[derive(Accounts)]
#[instruction(auction_id: u64)]
pub struct CreateAuction<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,
    #[account(
        init,
        payer = seller,
        space = 8 + Auction::INIT_SPACE,
        seeds = [AUCTION_SEED, seller.key().as_ref(), &auction_id.to_le_bytes()],
        bump
    )]
    pub auction: Account<'info, Auction>,
    pub group: Option<Account<'info, Group>>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_auction(
    ctx: Context<CreateAuction>,
    auction_id: u64,
    visibility: Visibility,
) -> Result<()> {
    let group_pubkey = match visibility {
        Visibility::Public => None,
        Visibility::GroupGated => {
            let group = ctx
                .accounts
                .group
                .as_ref()
                .ok_or(AuctionError::GroupRequired)?;
            require_keys_eq!(
                group.seller,
                ctx.accounts.seller.key(),
                AuctionError::GroupNotOwnedBySeller
            );
            Some(group.key())
        }
    };

    let auction = &mut ctx.accounts.auction;
    auction.seller = ctx.accounts.seller.key();
    auction.auction_id = auction_id;
    auction.visibility = visibility;
    auction.group = group_pubkey;
    auction.asset_count = 0;
    auction.bump = ctx.bumps.auction;
    Ok(())
}
