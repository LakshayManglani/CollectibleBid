use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Group {
    pub seller: Pubkey,
    pub group_id: u64,
    pub entry_deposit: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Membership {
    pub group: Pubkey,
    pub bidder: Pubkey,
    pub deposit: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Visibility {
    Public,
    GroupGated,
}

#[account]
#[derive(InitSpace)]
pub struct Auction {
    pub seller: Pubkey,
    pub auction_id: u64,
    pub visibility: Visibility,
    pub group: Option<Pubkey>,
    pub asset_count: u32,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum AssetStatus {
    Open,
    Settled,
}

#[account]
#[derive(InitSpace)]
pub struct Asset {
    pub auction: Pubkey,
    pub asset_id: u64,
    pub starting_price: u64,
    pub min_increment: u64,
    pub start_time: i64,
    pub end_time: i64,
    #[max_len(200)]
    pub description_uri: String,
    pub description_hash: [u8; 32],
    pub highest_bid: u64,
    pub highest_bidder: Option<Pubkey>,
    pub total_refundable: u64,
    pub status: AssetStatus,
    pub winner: Option<Pubkey>,
    pub vault_bump: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Bid {
    pub asset: Pubkey,
    pub bidder: Pubkey,
    pub locked: u64,
    pub refundable: u64,
    pub bump: u8,
}
