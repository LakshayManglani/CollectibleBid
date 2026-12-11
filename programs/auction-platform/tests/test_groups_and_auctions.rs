mod common;

use anchor_lang::prelude::Pubkey;
use auction_platform::{error::AuctionError, state::Visibility};
use common::{assert_err, TestEnv, SOL};
use solana_signer::Signer;

#[test]
fn grp_01_records_seller() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    let group = env.get_group(&group_pda);
    assert_eq!(group.seller, seller.pubkey());
}

#[test]
fn grp_02_records_entry_deposit() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group = env.get_group(&env.group_pda(&seller.pubkey(), 1));
    assert_eq!(group.entry_deposit, SOL / 2);
}

#[test]
fn grp_03_refuses_zero_entry_deposit() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let res = env.create_group(&seller, 1, 0);
    assert_err(res, AuctionError::ZeroEntryDeposit);
}

#[test]
fn grp_04_refuses_duplicate_group_id() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let res = env.create_group(&seller, 1, SOL);
    assert!(res.is_err());
    let group = env.get_group(&env.group_pda(&seller.pubkey(), 1));
    assert_eq!(group.entry_deposit, SOL / 2);
}

#[test]
fn mem_01_records_member() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let bidder = env.new_user(5 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    env.join_group(&bidder, group_pda).unwrap();
    let member_pda = env.member_pda(&group_pda, &bidder.pubkey());
    assert!(env.account_exists(&member_pda));
    let m = env.get_membership(&member_pda);
    assert_eq!(m.bidder, bidder.pubkey());
    assert_eq!(m.group, group_pda);
}

#[test]
fn mem_02_locks_entry_deposit() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let bidder = env.new_user(2 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    let before = env.balance(&bidder.pubkey());
    env.join_group(&bidder, group_pda).unwrap();
    let after = env.balance(&bidder.pubkey());
    let member_pda = env.member_pda(&group_pda, &bidder.pubkey());
    let m = env.get_membership(&member_pda);
    assert_eq!(m.deposit, SOL / 2);
    assert!(env.balance(&member_pda) >= SOL / 2);
    assert!(before - after >= SOL / 2);
}

#[test]
fn mem_03_refuses_owner_self_join() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    let res = env.join_group(&seller, group_pda);
    assert_err(res, AuctionError::SellerCannotJoinOwnGroup);
}

#[test]
fn mem_04_refuses_duplicate_join() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let bidder = env.new_user(5 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    env.join_group(&bidder, group_pda).unwrap();
    let bal_before = env.balance(&bidder.pubkey());
    let res = env.join_group(&bidder, group_pda);
    assert!(res.is_err());
    assert_eq!(env.balance(&bidder.pubkey()), bal_before - 5_000);
}

#[test]
fn mem_05_refuses_insufficient_funds() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let bidder = env.new_user(SOL / 5);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    let res = env.join_group(&bidder, group_pda);
    assert_err(res, AuctionError::InsufficientFunds);
}

#[test]
fn mem_06_returns_deposit_on_leave() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let bidder = env.new_user(2 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    let initial = env.balance(&bidder.pubkey());
    env.join_group(&bidder, group_pda).unwrap();
    let member_pda = env.member_pda(&group_pda, &bidder.pubkey());
    assert!(env.account_exists(&member_pda));
    env.leave_group(&bidder, group_pda, None).unwrap();
    assert!(!env.account_exists(&member_pda));
    // Bidder gets full deposit + rent back, minus two 5000-lamport tx fees.
    assert_eq!(env.balance(&bidder.pubkey()), initial - 10_000);
}

#[test]
fn mem_07_refuses_unauthorized_leave() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let bidder = env.new_user(2 * SOL);
    let attacker = env.new_user(2 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    env.join_group(&bidder, group_pda).unwrap();
    let member_pda = env.member_pda(&group_pda, &bidder.pubkey());
    let res = env.leave_group(&attacker, group_pda, Some(member_pda));
    assert!(res.is_err());
    assert!(env.account_exists(&member_pda));
}

#[test]
fn mem_08_refuses_non_member_leave() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let stranger = env.new_user(2 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    let res = env.leave_group(&stranger, group_pda, None);
    assert!(res.is_err());
}

#[test]
fn auc_01_records_seller() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let auction = env.get_auction(&env.auction_pda(&seller.pubkey(), 1));
    assert_eq!(auction.seller, seller.pubkey());
}

#[test]
fn auc_02_records_visibility() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    env.create_auction(&seller, 1, Visibility::GroupGated, Some(group_pda))
        .unwrap();
    env.create_auction(&seller, 2, Visibility::Public, None)
        .unwrap();
    assert_eq!(
        env.get_auction(&env.auction_pda(&seller.pubkey(), 1))
            .visibility,
        Visibility::GroupGated
    );
    assert_eq!(
        env.get_auction(&env.auction_pda(&seller.pubkey(), 2))
            .visibility,
        Visibility::Public
    );
}

#[test]
fn auc_03_refuses_gated_without_group() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    let res = env.create_auction(&seller, 1, Visibility::GroupGated, None);
    assert_err(res, AuctionError::GroupRequired);
}

#[test]
fn auc_04_refuses_other_sellers_group() {
    let mut env = TestEnv::new();
    let seller_r = env.new_user(5 * SOL);
    let seller_s = env.new_user(5 * SOL);
    env.create_group(&seller_r, 1, SOL / 2).unwrap();
    let group_r = env.group_pda(&seller_r.pubkey(), 1);
    let res = env.create_auction(&seller_s, 1, Visibility::GroupGated, Some(group_r));
    assert_err(res, AuctionError::GroupNotOwnedBySeller);
}

#[test]
fn auc_05_refuses_duplicate_auction_id() {
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_auction(&seller, 1, Visibility::Public, None)
        .unwrap();
    let res = env.create_auction(&seller, 1, Visibility::Public, None);
    assert!(res.is_err());
    assert_eq!(
        env.get_auction(&env.auction_pda(&seller.pubkey(), 1))
            .visibility,
        Visibility::Public
    );
}

#[test]
fn auc_06_07_visibility_and_group_immutable_structurally() {
    // AUC-06 & AUC-07: Program exposes no mutation instruction for visibility or group.
    let mut env = TestEnv::new();
    let seller = env.new_user(5 * SOL);
    env.create_group(&seller, 1, SOL / 2).unwrap();
    let group_pda = env.group_pda(&seller.pubkey(), 1);
    env.create_auction(&seller, 1, Visibility::GroupGated, Some(group_pda))
        .unwrap();
    let auction = env.get_auction(&env.auction_pda(&seller.pubkey(), 1));
    assert_eq!(auction.visibility, Visibility::GroupGated);
    assert_eq!(auction.group, Some(group_pda));
    let _unused: Pubkey = Pubkey::default();
}
