mod common;

use auction_platform::{
    error::AuctionError,
    state::{AssetStatus, Visibility},
};
use common::{assert_err, TestEnv, BASE_TIME, SOL};
use solana_signer::Signer;

#[test]
fn stl_01_02_03_04_05_07_one_step_settlement() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let b1 = env.new_user(5 * SOL);
    let b2 = env.new_user(5 * SOL);
    let caller = env.new_user(SOL);

    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let end = BASE_TIME + 3600;
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME,
        end,
        "ipfs://cid1".to_string(),
        [7; 32],
    )
    .unwrap();
    let asset_pda = env.asset_pda(&auction_pda, 1);

    let seller_after_list = env.balance(&seller.pubkey());
    env.place_bid(&b1, auction_pda, asset_pda, SOL, None, None)
        .unwrap();
    let b1_bid_pda = env.bid_pda(&asset_pda, &b1.pubkey());
    env.place_bid(&b2, auction_pda, asset_pda, 2 * SOL, Some(b1_bid_pda), None)
        .unwrap();
    let b2_bid_pda = env.bid_pda(&asset_pda, &b2.pubkey());

    // STL-07: Seller balance unchanged before settlement
    assert_eq!(env.balance(&seller.pubkey()), seller_after_list);

    // STL-02: Refused before end time
    env.set_time(end - 1);
    assert_err(
        env.settle_asset(
            &caller,
            auction_pda,
            seller.pubkey(),
            asset_pda,
            Some(b2.pubkey()),
            Some(b2_bid_pda),
        ),
        AuctionError::NotYetEnded,
    );

    // STL-01, STL-04, STL-05: Any wallet settles at end time, pays seller, closes winner Bid
    env.set_time(end);
    let winner_before_settle = env.balance(&b2.pubkey());
    env.settle_asset(
        &caller,
        auction_pda,
        seller.pubkey(),
        asset_pda,
        Some(b2.pubkey()),
        Some(b2_bid_pda),
    )
    .unwrap();
    let asset = env.get_asset(&asset_pda);
    assert_eq!(asset.status, AssetStatus::Settled);
    assert_eq!(asset.winner, Some(b2.pubkey()));
    assert_eq!(env.balance(&seller.pubkey()), seller_after_list + 2 * SOL);
    assert!(!env.account_exists(&b2_bid_pda));
    assert!(env.balance(&b2.pubkey()) > winner_before_settle);

    // STL-03: Refuses double settlement
    assert_err(
        env.settle_asset(&caller, auction_pda, seller.pubkey(), asset_pda, None, None),
        AuctionError::AlreadySettled,
    );
}

#[test]
fn stl_06_zero_bid_settle_pays_nothing() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let caller = env.new_user(SOL);

    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let end = BASE_TIME + 100;
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME,
        end,
        "ipfs://cid1".to_string(),
        [1; 32],
    )
    .unwrap();
    let asset_pda = env.asset_pda(&auction_pda, 1);

    let seller_before = env.balance(&seller.pubkey());
    env.set_time(end);
    env.settle_asset(&caller, auction_pda, seller.pubkey(), asset_pda, None, None)
        .unwrap();
    let asset = env.get_asset(&asset_pda);
    assert_eq!(asset.status, AssetStatus::Settled);
    assert_eq!(asset.winner, None);
    assert_eq!(env.balance(&seller.pubkey()), seller_before);
}

#[test]
fn ref_01_02_03_04_05_withdraw_refund_and_rent_reclaim() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let b1 = env.new_user(5 * SOL);
    let b2 = env.new_user(5 * SOL);
    let attacker = env.new_user(2 * SOL);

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
        [2; 32],
    )
    .unwrap();
    let asset_pda = env.asset_pda(&auction_pda, 1);
    let b1_bid_pda = env.bid_pda(&asset_pda, &b1.pubkey());
    let b2_bid_pda = env.bid_pda(&asset_pda, &b2.pubkey());

    env.place_bid(&b1, auction_pda, asset_pda, SOL, None, None)
        .unwrap();
    env.place_bid(&b2, auction_pda, asset_pda, 2 * SOL, Some(b1_bid_pda), None)
        .unwrap();

    // REF-04: Current highest bidder cannot withdraw
    assert_err(
        env.withdraw_refund(&b2, asset_pda, None),
        AuctionError::NothingRefundable,
    );

    // REF-02: Unauthorized wallet cannot withdraw B1's refund
    assert!(env
        .withdraw_refund(&attacker, asset_pda, Some(b1_bid_pda))
        .is_err());

    // REF-01 & REF-05: B1 withdraws full refund + Bid storage rent
    let b1_before = env.balance(&b1.pubkey());
    env.withdraw_refund(&b1, asset_pda, None).unwrap();
    assert!(!env.account_exists(&b1_bid_pda));
    assert!(env.balance(&b1.pubkey()) > b1_before + SOL);
    assert_eq!(env.get_asset(&asset_pda).total_refundable, 0);

    // REF-03: Second withdrawal refused
    assert!(env.withdraw_refund(&b1, asset_pda, None).is_err());
    let _ = b2_bid_pda;
}

#[test]
fn cln_01_02_03_04_reclaim_settled_asset_storage() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let stranger = env.new_user(2 * SOL);
    let b1 = env.new_user(5 * SOL);
    let b2 = env.new_user(5 * SOL);

    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction_pda = env.auction_pda(&seller.pubkey(), 1);
    let end = BASE_TIME + 500;
    env.add_asset(
        &seller,
        auction_pda,
        1,
        SOL,
        SOL / 10,
        BASE_TIME,
        end,
        "ipfs://cid1".to_string(),
        [3; 32],
    )
    .unwrap();
    let asset_pda = env.asset_pda(&auction_pda, 1);
    let vault_pda = env.vault_pda(&asset_pda);
    let b1_bid_pda = env.bid_pda(&asset_pda, &b1.pubkey());
    let b2_bid_pda = env.bid_pda(&asset_pda, &b2.pubkey());

    env.place_bid(&b1, auction_pda, asset_pda, SOL, None, None)
        .unwrap();
    env.place_bid(&b2, auction_pda, asset_pda, 2 * SOL, Some(b1_bid_pda), None)
        .unwrap();

    // CLN-03: Refused while still open
    assert_err(
        env.close_settled_asset(&seller, auction_pda, asset_pda),
        AuctionError::AssetNotSettled,
    );

    env.set_time(end);
    env.settle_asset(
        &seller,
        auction_pda,
        seller.pubkey(),
        asset_pda,
        Some(b2.pubkey()),
        Some(b2_bid_pda),
    )
    .unwrap();

    // CLN-04: Refused while B1 still has unwithdrawn refund!
    assert_err(
        env.close_settled_asset(&seller, auction_pda, asset_pda),
        AuctionError::UnclaimedRefundsRemain,
    );

    // B1 withdraws safely
    env.withdraw_refund(&b1, asset_pda, None).unwrap();

    // CLN-02: Non-seller refused
    assert_err(
        env.close_settled_asset(&stranger, auction_pda, asset_pda),
        AuctionError::NotAuctionSeller,
    );

    // CLN-01: Seller reclaims Asset + Vault rent once total_refundable == 0
    let seller_before = env.balance(&seller.pubkey());
    env.close_settled_asset(&seller, auction_pda, asset_pda)
        .unwrap();
    assert!(!env.account_exists(&asset_pda));
    assert_eq!(env.balance(&vault_pda), 0);
    assert!(env.balance(&seller.pubkey()) > seller_before);
}
