pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use error::*;
pub use instructions::*;
pub use state::*;

declare_id!("9ihKvT5XyzYtnaForWvbxx7cjQnuartLRhDzgGi3zxaE");

#[program]
pub mod auction_platform {
    use super::*;

    pub fn create_group(
        ctx: Context<CreateGroup>,
        group_id: u64,
        entry_deposit: u64,
    ) -> Result<()> {
        instructions::create_group::handle_create_group(ctx, group_id, entry_deposit)
    }

    pub fn join_group(ctx: Context<JoinGroup>) -> Result<()> {
        instructions::join_group::handle_join_group(ctx)
    }

    pub fn leave_group(ctx: Context<LeaveGroup>) -> Result<()> {
        instructions::leave_group::handle_leave_group(ctx)
    }

    pub fn create_auction(
        ctx: Context<CreateAuction>,
        auction_id: u64,
        visibility: Visibility,
    ) -> Result<()> {
        instructions::create_auction::handle_create_auction(ctx, auction_id, visibility)
    }

    pub fn add_asset(
        ctx: Context<AddAsset>,
        asset_id: u64,
        starting_price: u64,
        min_increment: u64,
        start_time: i64,
        end_time: i64,
        description_uri: String,
        description_hash: [u8; 32],
    ) -> Result<()> {
        instructions::add_asset::handle_add_asset(
            ctx,
            asset_id,
            starting_price,
            min_increment,
            start_time,
            end_time,
            description_uri,
            description_hash,
        )
    }

    pub fn remove_asset(ctx: Context<RemoveAsset>) -> Result<()> {
        instructions::remove_asset::handle_remove_asset(ctx)
    }

    pub fn place_bid(ctx: Context<PlaceBid>, target_bid: u64) -> Result<()> {
        instructions::place_bid::handle_place_bid(ctx, target_bid)
    }

    pub fn settle_asset(ctx: Context<SettleAsset>) -> Result<()> {
        instructions::settle_asset::handle_settle_asset(ctx)
    }

    pub fn withdraw_refund(ctx: Context<WithdrawRefund>) -> Result<()> {
        instructions::withdraw_refund::handle_withdraw_refund(ctx)
    }

    pub fn close_settled_asset(ctx: Context<CloseSettledAsset>) -> Result<()> {
        instructions::close_settled_asset::handle_close_settled_asset(ctx)
    }
}
