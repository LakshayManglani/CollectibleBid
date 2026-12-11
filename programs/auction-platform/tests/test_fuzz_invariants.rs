mod common;

use anchor_lang::{prelude::Pubkey, Space};
use auction_platform::state::{AssetStatus, Visibility};
use common::{TestEnv, BASE_TIME, SOL};
use proptest::prelude::*;
use solana_signer::Signer;

#[derive(Debug, Clone)]
enum Action {
    JoinGroup { bidder_idx: usize },
    LeaveGroup { bidder_idx: usize },
    Bid { asset_idx: usize, bidder_idx: usize, extra_steps: u64 },
    WithdrawRefund { asset_idx: usize, bidder_idx: usize },
    AdvanceTime { delta: i64 },
    Settle { asset_idx: usize },
    CloseSettled { asset_idx: usize },
    SpoofVaultLamports { asset_idx: usize, lamports: u64 },
}

fn action_strategy() -> impl Strategy<Value = Action> {
    prop_oneof![
        (0usize..3).prop_map(|bidder_idx| Action::JoinGroup { bidder_idx }),
        (0usize..3).prop_map(|bidder_idx| Action::LeaveGroup { bidder_idx }),
        (0usize..2, 0usize..3, 0u64..4).prop_map(|(asset_idx, bidder_idx, extra_steps)| {
            Action::Bid {
                asset_idx,
                bidder_idx,
                extra_steps,
            }
        }),
        (0usize..2, 0usize..3)
            .prop_map(|(asset_idx, bidder_idx)| Action::WithdrawRefund { asset_idx, bidder_idx }),
        (1i64..400).prop_map(|delta| Action::AdvanceTime { delta }),
        (0usize..2).prop_map(|asset_idx| Action::Settle { asset_idx }),
        (0usize..2).prop_map(|asset_idx| Action::CloseSettled { asset_idx }),
        (0usize..2, 1_000u64..50_000).prop_map(|(asset_idx, lamports)| {
            Action::SpoofVaultLamports { asset_idx, lamports }
        }),
    ]
}

#[derive(Default, Clone)]
struct AssetOracle {
    pda: Pubkey,
    vault_pda: Pubkey,
    settled: bool,
    settled_winner: Option<Pubkey>,
    settled_bid: u64,
    total_bid_in: u64,
    total_paid_out: u64,
    closed: bool,
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(16))]

    #[test]
    fn inv_01_to_06_stateful_solvency_fuzz(actions in prop::collection::vec(action_strategy(), 15..25)) {
        let mut env = TestEnv::new();
        let seller = env.new_user(20 * SOL);
        let bidders = [
            env.new_user(20 * SOL),
            env.new_user(20 * SOL),
            env.new_user(20 * SOL),
        ];
        let spoofer = env.new_user(5 * SOL);

        let entry_deposit = SOL / 5;
        env.create_group(&seller, 1, entry_deposit).unwrap();
        let group_pda = env.group_pda(&seller.pubkey(), 1);

        // Auction 0: Public; Auction 1: GroupGated
        env.create_auction(&seller, 1, Visibility::Public, None).unwrap();
        env.create_auction(&seller, 2, Visibility::GroupGated, Some(group_pda)).unwrap();
        let auctions = [
            env.auction_pda(&seller.pubkey(), 1),
            env.auction_pda(&seller.pubkey(), 2),
        ];

        let mut oracles = [AssetOracle::default(), AssetOracle::default()];
        for idx in 0..2 {
            env.add_asset(
                &seller,
                auctions[idx],
                (idx + 1) as u64,
                SOL / 2,
                SOL / 10,
                BASE_TIME,
                BASE_TIME + 1_000,
                format!("ipfs://cid{idx}"),
                [idx as u8; 32],
            ).unwrap();
            let asset_pda = env.asset_pda(&auctions[idx], (idx + 1) as u64);
            oracles[idx].pda = asset_pda;
            oracles[idx].vault_pda = env.vault_pda(&asset_pda);
        }

        let mut seller_expected_delta: i128 = 0;
        let seller_baseline_before_settle = env.balance(&seller.pubkey()) as i128;

        for action in actions {
            // Snapshot other asset state for INV-02 / INV-03 checks on single-asset actions
            let prev_asset_0 = if env.account_exists(&oracles[0].pda) {
                Some((env.get_asset(&oracles[0].pda), env.balance(&oracles[0].vault_pda)))
            } else {
                None
            };
            let prev_asset_1 = if env.account_exists(&oracles[1].pda) {
                Some((env.get_asset(&oracles[1].pda), env.balance(&oracles[1].vault_pda)))
            } else {
                None
            };

            let mut touched_asset: Option<usize> = None;

            match action {
                Action::JoinGroup { bidder_idx } => {
                    let _ = env.join_group(&bidders[bidder_idx], group_pda);
                }
                Action::LeaveGroup { bidder_idx } => {
                    let _ = env.leave_group(&bidders[bidder_idx], group_pda, None);
                }
                Action::Bid { asset_idx, bidder_idx, extra_steps } => {
                    touched_asset = Some(asset_idx);
                    if !oracles[asset_idx].closed && env.account_exists(&oracles[asset_idx].pda) {
                        let asset = env.get_asset(&oracles[asset_idx].pda);
                        let min_bid = if asset.highest_bidder.is_none() {
                            asset.starting_price
                        } else {
                            asset.highest_bid + asset.min_increment
                        };
                        let target_bid = min_bid + extra_steps * (SOL / 10);
                        let prev_bid_pda = asset.highest_bidder.map(|pk| env.bid_pda(&oracles[asset_idx].pda, &pk));
                        let member_pda = if asset_idx == 1 {
                            Some(env.member_pda(&group_pda, &bidders[bidder_idx].pubkey()))
                        } else {
                            None
                        };
                        let vault_before = env.balance(&oracles[asset_idx].vault_pda);
                        if env.place_bid(
                            &bidders[bidder_idx],
                            auctions[asset_idx],
                            oracles[asset_idx].pda,
                            target_bid,
                            prev_bid_pda,
                            member_pda,
                        ).is_ok() {
                            let deposited = env.balance(&oracles[asset_idx].vault_pda) - vault_before;
                            oracles[asset_idx].total_bid_in += deposited;
                        }
                    }
                }
                Action::WithdrawRefund { asset_idx, bidder_idx } => {
                    touched_asset = Some(asset_idx);
                    if !oracles[asset_idx].closed && env.account_exists(&oracles[asset_idx].pda) {
                        let vault_before = env.balance(&oracles[asset_idx].vault_pda);
                        if env.withdraw_refund(&bidders[bidder_idx], oracles[asset_idx].pda, None).is_ok() {
                            let withdrawn = vault_before - env.balance(&oracles[asset_idx].vault_pda);
                            oracles[asset_idx].total_paid_out += withdrawn;
                        }
                    }
                }
                Action::AdvanceTime { delta } => {
                    env.advance_time(delta);
                }
                Action::Settle { asset_idx } => {
                    touched_asset = Some(asset_idx);
                    if !oracles[asset_idx].closed && env.account_exists(&oracles[asset_idx].pda) {
                        let asset_before = env.get_asset(&oracles[asset_idx].pda);
                        let winner_opt = asset_before.highest_bidder;
                        let winner_bid_opt = winner_opt.map(|w| env.bid_pda(&oracles[asset_idx].pda, &w));
                        let seller_before = env.balance(&seller.pubkey());
                        if env.settle_asset(
                            &spoofer,
                            auctions[asset_idx],
                            seller.pubkey(),
                            oracles[asset_idx].pda,
                            winner_opt,
                            winner_bid_opt,
                        ).is_ok() {
                            let paid = env.balance(&seller.pubkey()) - seller_before;
                            oracles[asset_idx].total_paid_out += paid;
                            seller_expected_delta += paid as i128;
                            let asset_after = env.get_asset(&oracles[asset_idx].pda);
                            oracles[asset_idx].settled = true;
                            oracles[asset_idx].settled_winner = asset_after.winner;
                            oracles[asset_idx].settled_bid = asset_after.highest_bid;
                        }
                    }
                }
                Action::CloseSettled { asset_idx } => {
                    touched_asset = Some(asset_idx);
                    if !oracles[asset_idx].closed && env.account_exists(&oracles[asset_idx].pda) {
                        let seller_before = env.balance(&seller.pubkey()) as i128;
                        let closed = env
                            .close_settled_asset(&seller, auctions[asset_idx], oracles[asset_idx].pda)
                            .is_ok();
                        seller_expected_delta +=
                            env.balance(&seller.pubkey()) as i128 - seller_before;
                        if closed {
                            oracles[asset_idx].closed = true;
                        }
                    }
                }
                Action::SpoofVaultLamports { asset_idx, lamports } => {
                    if !oracles[asset_idx].closed {
                        let _ = env.send_raw_sol(&spoofer, &oracles[asset_idx].vault_pda, lamports);
                    }
                }
            }

            // INV-02 & INV-03: Action on asset X never changes asset Y's state or vault!
            if let Some(0) = touched_asset {
                if let Some((prev_a1, prev_v1)) = prev_asset_1 {
                    let cur_a1 = env.get_asset(&oracles[1].pda);
                    prop_assert_eq!(cur_a1.highest_bid, prev_a1.highest_bid);
                    prop_assert_eq!(cur_a1.highest_bidder, prev_a1.highest_bidder);
                    prop_assert_eq!(cur_a1.total_refundable, prev_a1.total_refundable);
                    prop_assert_eq!(cur_a1.status, prev_a1.status);
                    prop_assert_eq!(env.balance(&oracles[1].vault_pda), prev_v1);
                }
            } else if let Some(1) = touched_asset {
                if let Some((prev_a0, prev_v0)) = prev_asset_0 {
                    let cur_a0 = env.get_asset(&oracles[0].pda);
                    prop_assert_eq!(cur_a0.highest_bid, prev_a0.highest_bid);
                    prop_assert_eq!(cur_a0.highest_bidder, prev_a0.highest_bidder);
                    prop_assert_eq!(cur_a0.total_refundable, prev_a0.total_refundable);
                    prop_assert_eq!(cur_a0.status, prev_a0.status);
                    prop_assert_eq!(env.balance(&oracles[0].vault_pda), prev_v0);
                }
            }

            // INV-01, INV-04, INV-05 per asset
            let rent_vault_min = env.rent_min(0);
            for idx in 0..2 {
                prop_assert!(oracles[idx].total_paid_out <= oracles[idx].total_bid_in);
                if env.account_exists(&oracles[idx].pda) {
                    let asset = env.get_asset(&oracles[idx].pda);
                    let mut sum_locked = 0u64;
                    let mut sum_ref = 0u64;
                    for b in &bidders {
                        let bid_pda = env.bid_pda(&oracles[idx].pda, &b.pubkey());
                        if env.account_exists(&bid_pda) {
                            let bid = env.get_bid(&bid_pda);
                            sum_locked += bid.locked;
                            sum_ref += bid.refundable;
                        }
                    }
                    prop_assert_eq!(sum_ref, asset.total_refundable);
                    let unsettled_locked = if asset.status == AssetStatus::Open {
                        prop_assert_eq!(sum_locked, asset.highest_bid);
                        asset.highest_bid
                    } else {
                        prop_assert_eq!(sum_locked, 0);
                        0
                    };
                    prop_assert!(
                        env.balance(&oracles[idx].vault_pda) >= rent_vault_min + unsettled_locked + sum_ref
                    );
                    if oracles[idx].settled {
                        prop_assert_eq!(asset.status, AssetStatus::Settled);
                        prop_assert_eq!(asset.winner, oracles[idx].settled_winner);
                        prop_assert_eq!(asset.highest_bid, oracles[idx].settled_bid);
                    }
                }
            }

            // INV-06: Every active Membership PDA holds >= entry_deposit + rent
            let member_rent = env.rent_min(8 + auction_platform::state::Membership::INIT_SPACE);
            for b in &bidders {
                let mpda = env.member_pda(&group_pda, &b.pubkey());
                if env.account_exists(&mpda) {
                    let m = env.get_membership(&mpda);
                    prop_assert_eq!(m.deposit, entry_deposit);
                    prop_assert!(env.balance(&mpda) >= member_rent + entry_deposit);
                }
            }

            // STL-07: Seller only gained from settled payouts or close_settled rent reclaim
            let seller_cur = env.balance(&seller.pubkey()) as i128;
            prop_assert_eq!(seller_cur, seller_baseline_before_settle + seller_expected_delta);
        }
    }
}
