use anchor_lang::prelude::*;

use crate::constants::MEMBER_SEED;
use crate::error::AuctionError;
use crate::state::{Group, Membership};

#[derive(Accounts)]
pub struct LeaveGroup<'info> {
    #[account(mut)]
    pub bidder: Signer<'info>,
    pub group: Account<'info, Group>,
    #[account(
        mut,
        close = bidder,
        seeds = [MEMBER_SEED, group.key().as_ref(), bidder.key().as_ref()],
        bump = membership.bump,
        constraint = membership.group == group.key(),
        constraint = membership.bidder == bidder.key() @ AuctionError::NotMemberOwner
    )]
    pub membership: Account<'info, Membership>,
}

pub fn handle_leave_group(_ctx: Context<LeaveGroup>) -> Result<()> {
    // Anchor's `close = bidder` returns both rent and locked entry_deposit.
    Ok(())
}
