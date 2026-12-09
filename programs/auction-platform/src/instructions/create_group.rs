use anchor_lang::prelude::*;

use crate::constants::GROUP_SEED;
use crate::error::AuctionError;
use crate::state::Group;

#[derive(Accounts)]
#[instruction(group_id: u64)]
pub struct CreateGroup<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,
    #[account(
        init,
        payer = seller,
        space = 8 + Group::INIT_SPACE,
        seeds = [GROUP_SEED, seller.key().as_ref(), &group_id.to_le_bytes()],
        bump
    )]
    pub group: Account<'info, Group>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_group(
    ctx: Context<CreateGroup>,
    group_id: u64,
    entry_deposit: u64,
) -> Result<()> {
    require!(entry_deposit > 0, AuctionError::ZeroEntryDeposit);

    let group = &mut ctx.accounts.group;
    group.seller = ctx.accounts.seller.key();
    group.group_id = group_id;
    group.entry_deposit = entry_deposit;
    group.bump = ctx.bumps.group;
    Ok(())
}
