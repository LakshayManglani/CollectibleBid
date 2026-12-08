use anchor_lang::prelude::*;

#[constant]
pub const GROUP_SEED: &[u8] = b"group";

#[constant]
pub const MEMBER_SEED: &[u8] = b"member";

#[constant]
pub const AUCTION_SEED: &[u8] = b"auction";

#[constant]
pub const ASSET_SEED: &[u8] = b"asset";

#[constant]
pub const BID_SEED: &[u8] = b"bid";

#[constant]
pub const VAULT_SEED: &[u8] = b"vault";

pub const MAX_DESCRIPTION_URI_LEN: usize = 200;
