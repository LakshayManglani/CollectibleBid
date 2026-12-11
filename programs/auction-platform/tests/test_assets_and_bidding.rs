mod common;

use auction_platform::{error::AuctionError, state::Visibility};
use common::{assert_err, TestEnv, BASE_TIME, SOL};
use solana_signer::Signer;

fn hash_bytes(tag: u8) -> [u8; 32] {
    [tag; 32]
}

#[test]
fn ast_01_adds_asset() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME + 100,
        BASE_TIME + 3600,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    )
    .unwrap();
    assert_eq!(env.get_auction(&auction_pda).asset_count, 1);
    assert!(env.account_exists(&env.asset_pda(&auction_pda, 1)));
}

#[test]
fn ast_02_refuses_non_owner_add() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let stranger = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let res = env.add_asset(
        &stranger,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME + 100,
        BASE_TIME + 3600,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    );
    assert_err(res, AuctionError::NotAuctionSeller);
    assert_eq!(env.get_auction(&auction_pda).asset_count, 0);
}

#[test]
fn ast_03_04_records_terms_uri_and_hash() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let h = hash_bytes(42);
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME + 3600,
        BASE_TIME + 7200,
        "ipfs://cid1".to_string(),
        h,
    )
    .unwrap();
    let asset = env.get_asset(&env.asset_pda(&auction_pda, 1));
    assert_eq!(asset.starting_price, SOL);
    assert_eq!(asset.min_increment, SOL / 10);
    assert_eq!(asset.start_time, BASE_TIME + 3600);
    assert_eq!(asset.end_time, BASE_TIME + 7200);
    assert_eq!(asset.description_uri, "ipfs://cid1");
    assert_eq!(asset.description_hash, h);
}

#[test]
fn ast_05_refuses_zero_starting_price() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let res = env.add_asset(
        &seller,
        auction_pda,
        1,
        0,
        SOL / 10,
        BASE_TIME + 100,
        BASE_TIME + 200,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    );
    assert_err(res, AuctionError::ZeroStartingPrice);
}

#[test]
fn ast_06_refuses_zero_increment() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let res = env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        0,
        BASE_TIME + 100,
        BASE_TIME + 200,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    );
    assert_err(res, AuctionError::ZeroIncrement);
}

#[test]
fn ast_07_refuses_end_not_after_start() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let res_eq = env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME + 3600,
        BASE_TIME + 3600,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    );
    assert_err(res_eq, AuctionError::InvalidTimeRange);
    let res_lt = env.add_asset(
        &seller,
        auction_pda,
        2,
        SOL,
        SOL / 10,
        BASE_TIME + 3600,
        BASE_TIME + 1800,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    );
    assert_err(res_lt, AuctionError::InvalidTimeRange);
}

#[test]
fn ast_08_refuses_start_in_past() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let res = env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME - 1,
        BASE_TIME + 3600,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    );
    assert_err(res, AuctionError::StartInPast);
}

#[test]
fn ast_09_refuses_uri_over_200_bytes() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let too_long = "a".repeat(201);
    let res = env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME + 100,
        BASE_TIME + 3600,
        too_long,
        hash_bytes(1),
    );
    assert_err(res, AuctionError::UriTooLong);
}

#[test]
fn ast_10_11_12_13_remove_and_immutability() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let stranger = env.new_user(5 * SOL);
    let bidder = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);

    // AST-12: non-owner cannot remove
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME,
        BASE_TIME + 3600,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    )
    .unwrap();
    let asset1 = env.asset_pda(&auction_pda, 1);
    assert_err(
        env.remove_asset(&stranger, auction_pda, asset1),
        AuctionError::NotAuctionSeller,
    );

    // AST-11: owner can remove with 0 bids
    let before = env.balance(&seller.pubkey());
    env.remove_asset(&seller, auction_pda, asset1).unwrap();
    assert!(!env.account_exists(&asset1));
    assert_eq!(env.get_auction(&auction_pda).asset_count, 0);
    assert!(env.balance(&seller.pubkey()) > before);

    // AST-13: cannot remove once bid is placed; AST-10: terms remain locked
    env.add_asset(
        &seller,
        auction_pda,
        2,
        SOL,
        SOL / 10,
        BASE_TIME,
        BASE_TIME + 3600,
        "ipfs://cid2".to_string(),
        hash_bytes(2),
    )
    .unwrap();
    let asset2 = env.asset_pda(&auction_pda, 2);
    env.place_bid(&bidder, auction_pda, asset2, SOL, None, None)
        .unwrap();
    assert_err(
        env.remove_asset(&seller, auction_pda, asset2),
        AuctionError::AssetHasBids,
    );
    assert_eq!(env.get_asset(&asset2).starting_price, SOL);
}

#[test]
fn bid_01_03_04_escrow_highest_and_displaced_refund() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let b1 = env.new_user(5 * SOL);
    let b2 = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME,
        BASE_TIME + 3600,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    )
    .unwrap();
    let asset_pda = env.asset_pda(&auction_pda, 1);
    let vault_pda = env.vault_pda(&asset_pda);

    let vault_before = env.balance(&vault_pda);
    let b1_before = env.balance(&b1.pubkey());
    env.place_bid(&b1, auction_pda, asset_pda, SOL, None, None)
        .unwrap();
    assert_eq!(env.balance(&vault_pda) - vault_before, SOL);
    assert!(b1_before - env.balance(&b1.pubkey()) >= SOL);
    let asset = env.get_asset(&asset_pda);
    assert_eq!(asset.highest_bid, SOL);
    assert_eq!(asset.highest_bidder, Some(b1.pubkey()));

    // BID-04: B2 outbids B1 -> B1's locked moves to refundable immediately
    let b1_bid_pda = env.bid_pda(&asset_pda, &b1.pubkey());
    env.place_bid(
        &b2,
        auction_pda,
        asset_pda,
        SOL + SOL / 2,
        Some(b1_bid_pda),
        None,
    )
    .unwrap();
    let b1_bid = env.get_bid(&b1_bid_pda);
    assert_eq!(b1_bid.locked, 0);
    assert_eq!(b1_bid.refundable, SOL);
    assert_eq!(env.get_asset(&asset_pda).total_refundable, SOL);
}

#[test]
fn bid_02_top_up_delta_reuses_refund() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let b1 = env.new_user(5 * SOL);
    let b2 = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME,
        BASE_TIME + 3600,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    )
    .unwrap();
    let asset_pda = env.asset_pda(&auction_pda, 1);
    let vault_pda = env.vault_pda(&asset_pda);
    let b1_bid_pda = env.bid_pda(&asset_pda, &b1.pubkey());
    let b2_bid_pda = env.bid_pda(&asset_pda, &b2.pubkey());

    // B1 bids 1 SOL
    env.place_bid(&b1, auction_pda, asset_pda, SOL, None, None)
        .unwrap();
    // B2 bids 1.5 SOL
    env.place_bid(
        &b2,
        auction_pda,
        asset_pda,
        SOL + SOL / 2,
        Some(b1_bid_pda),
        None,
    )
    .unwrap();

    // B1 now has 1 SOL refundable and rebids target 2 SOL -> only 1 SOL leaves wallet!
    let b1_before_rebid = env.balance(&b1.pubkey());
    let vault_before_rebid = env.balance(&vault_pda);
    env.place_bid(&b1, auction_pda, asset_pda, 2 * SOL, Some(b2_bid_pda), None)
        .unwrap();

    // Only 1 SOL (+5000 lamport tx fee) leaves B1's wallet (Bid PDA already existed)
    assert_eq!(b1_before_rebid - env.balance(&b1.pubkey()), SOL + 5_000);
    assert_eq!(env.balance(&vault_pda) - vault_before_rebid, SOL);

    let b1_bid = env.get_bid(&b1_bid_pda);
    assert_eq!(b1_bid.refundable, 0);
    assert_eq!(b1_bid.locked, 2 * SOL);
    assert_eq!(env.get_asset(&asset_pda).total_refundable, SOL + SOL / 2);
}

#[test]
fn bid_05_06_time_window_refusals() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let b1 = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let start = BASE_TIME + 100;
    let end = BASE_TIME + 200;
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        start,
        end,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    )
    .unwrap();
    let asset_pda = env.asset_pda(&auction_pda, 1);

    // BID-05: T = start - 1
    env.set_time(start - 1);
    assert_err(
        env.place_bid(&b1, auction_pda, asset_pda, SOL, None, None),
        AuctionError::BidNotStarted,
    );

    // BID-06: T = end
    env.set_time(end);
    assert_err(
        env.place_bid(&b1, auction_pda, asset_pda, SOL, None, None),
        AuctionError::BiddingEnded,
    );
}

#[test]
fn bid_07_08_price_and_increment_refusals() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let b1 = env.new_user(5 * SOL);
    let b2 = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME,
        BASE_TIME + 3600,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    )
    .unwrap();
    let asset_pda = env.asset_pda(&auction_pda, 1);

    // BID-07
    assert_err(
        env.place_bid(&b1, auction_pda, asset_pda, SOL - 1, None, None),
        AuctionError::BelowStartingPrice,
    );
    env.place_bid(&b1, auction_pda, asset_pda, SOL, None, None)
        .unwrap();

    // BID-08
    let b1_bid_pda = env.bid_pda(&asset_pda, &b1.pubkey());
    assert_err(
        env.place_bid(
            &b2,
            auction_pda,
            asset_pda,
            SOL + SOL / 10 - 1,
            Some(b1_bid_pda),
            None,
        ),
        AuctionError::BelowMinIncrement,
    );
    env.place_bid(
        &b2,
        auction_pda,
        asset_pda,
        SOL + SOL / 10,
        Some(b1_bid_pda),
        None,
    )
    .unwrap();
}

#[test]
fn bid_09_10_11_12_13_actor_membership_funds_and_atomicity() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let member = env.new_user(5 * SOL);
    let non_member = env.new_user(5 * SOL);
    let poor_member = env.new_user(2 * SOL);

    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    env.join_group(&member, group_pda).unwrap();
    env.join_group(&poor_member, group_pda).unwrap(); // leaves ~1.5 SOL

    env.create_auction(&seller, 1, Visibility::GroupGated, Some(group_pda))
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME,
        BASE_TIME + 3600,
        "ipfs://cid1".to_string(),
        hash_bytes(1),
    )
    .unwrap();
    let asset_pda = env.asset_pda(&auction_pda, 1);
    let vault_pda = env.vault_pda(&asset_pda);

    // BID-09: Seller cannot bid
    assert_err(
        env.place_bid(&seller, auction_pda, asset_pda, SOL, None, None),
        AuctionError::SellerCannotBid,
    );

    // BID-10: Non-member refused
    assert_err(
        env.place_bid(&non_member, auction_pda, asset_pda, SOL, None, None),
        AuctionError::NotGroupMember,
    );

    // Valid member bid
    let member_pda = env.member_pda(&group_pda, &member.pubkey());
    env.place_bid(&member, auction_pda, asset_pda, SOL, None, Some(member_pda))
        .unwrap();

    // BID-11: Current highest bidder cannot re-bid on own lead
    let member_bid_pda = env.bid_pda(&asset_pda, &member.pubkey());
    assert_err(
        env.place_bid(
            &member,
            auction_pda,
            asset_pda,
            2 * SOL,
            Some(member_bid_pda),
            Some(member_pda),
        ),
        AuctionError::AlreadyHighestBidder,
    );

    // Poor member bids 1.1 SOL (leaving ~0.4 SOL), gets outbid, then tries target 2 SOL (needs 0.9 > 0.4)
    let poor_membership = env.member_pda(&group_pda, &poor_member.pubkey());
    env.place_bid(
        &poor_member,
        auction_pda,
        asset_pda,
        SOL + SOL / 10,
        Some(member_bid_pda),
        Some(poor_membership),
    )
    .unwrap();
    let poor_bid_pda = env.bid_pda(&asset_pda, &poor_member.pubkey());
    env.place_bid(
        &member,
        auction_pda,
        asset_pda,
        SOL + 2 * (SOL / 10),
        Some(poor_bid_pda),
        Some(member_pda),
    )
    .unwrap();

    // BID-12 + BID-13: insufficient delta leaves all state unchanged
    let vault_before = env.balance(&vault_pda);
    let poor_before = env.balance(&poor_member.pubkey());
    let asset_before = env.get_asset(&asset_pda);
    assert_err(
        env.place_bid(
            &poor_member,
            auction_pda,
            asset_pda,
            2 * SOL,
            Some(member_bid_pda),
            Some(poor_membership),
        ),
        AuctionError::InsufficientFunds,
    );
    assert_eq!(env.balance(&vault_pda), vault_before);
    assert_eq!(env.balance(&poor_member.pubkey()), poor_before - 5_000);
    assert_eq!(
        env.get_asset(&asset_pda).highest_bid,
        asset_before.highest_bid
    );
}
