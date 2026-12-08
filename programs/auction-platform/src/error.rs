use anchor_lang::prelude::*;

#[error_code]
pub enum AuctionError {
    #[msg("Group entry deposit must be greater than zero")]
    ZeroEntryDeposit,
    #[msg("Group owner cannot join their own group")]
    SellerCannotJoinOwnGroup,
    #[msg("Wallet has insufficient SOL for this operation")]
    InsufficientFunds,
    #[msg("Only the member who owns this membership can leave")]
    NotMemberOwner,
    #[msg("Group-gated auction requires a group account")]
    GroupRequired,
    #[msg("Group-gated auction cannot reference another seller's group")]
    GroupNotOwnedBySeller,
    #[msg("Only the auction owner can perform this action")]
    NotAuctionSeller,
    #[msg("Asset starting price must be greater than zero")]
    ZeroStartingPrice,
    #[msg("Asset minimum bid increment must be greater than zero")]
    ZeroIncrement,
    #[msg("Asset end time must be strictly after start time")]
    InvalidTimeRange,
    #[msg("Asset start time cannot be in the past")]
    StartInPast,
    #[msg("Asset description URI exceeds 200 bytes")]
    UriTooLong,
    #[msg("Cannot remove an asset that already has bids")]
    AssetHasBids,
    #[msg("Asset bidding has not started yet")]
    BidNotStarted,
    #[msg("Asset bidding has already ended")]
    BiddingEnded,
    #[msg("First bid must be at least the starting price")]
    BelowStartingPrice,
    #[msg("Bid must be at least highest bid plus minimum increment")]
    BelowMinIncrement,
    #[msg("Seller cannot bid on their own asset")]
    SellerCannotBid,
    #[msg("Bidder must join the group to bid in this auction")]
    NotGroupMember,
    #[msg("Current highest bidder cannot outbid themselves")]
    AlreadyHighestBidder,
    #[msg("Asset has not reached its end time yet")]
    NotYetEnded,
    #[msg("Asset has already been settled")]
    AlreadySettled,
    #[msg("Provided seller account does not match auction owner")]
    WrongSeller,
    #[msg("Previous highest bidder account is missing or invalid")]
    InvalidPreviousBid,
    #[msg("Winner account or bid account is missing or invalid")]
    InvalidWinnerAccounts,
    #[msg("Only the bid owner can withdraw this refund")]
    NotBidOwner,
    #[msg("No refundable balance available to withdraw")]
    NothingRefundable,
    #[msg("Asset must be settled before reclaiming storage")]
    AssetNotSettled,
    #[msg("Outbid refunds must be withdrawn before closing asset")]
    UnclaimedRefundsRemain,
    #[msg("Arithmetic overflow or underflow occurred")]
    MathOverflow,
    #[msg("Auction does not match the referenced asset")]
    AuctionMismatch,
    #[msg("Vault account does not match asset")]
    VaultMismatch,
}
