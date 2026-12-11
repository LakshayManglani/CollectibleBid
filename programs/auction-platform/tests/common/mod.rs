#![allow(dead_code)]

use anchor_lang::{
    prelude::Pubkey,
    solana_program::instruction::Instruction,
    system_program, AccountDeserialize, InstructionData, ToAccountMetas,
};
use auction_platform::{
    constants::{ASSET_SEED, AUCTION_SEED, BID_SEED, GROUP_SEED, MEMBER_SEED, VAULT_SEED},
    error::AuctionError,
    state::{Asset, Auction, Bid, Group, Membership, Visibility},
};
use litesvm::{
    types::{FailedTransactionMetadata, TransactionMetadata},
    LiteSVM,
};
use solana_clock::Clock;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

pub const SOL: u64 = 1_000_000_000;
pub const BASE_TIME: i64 = 1_700_000_000;
pub const CLOCK_ID: Pubkey =
    anchor_lang::prelude::pubkey!("SysvarC1ock11111111111111111111111111111111");

pub struct TestEnv {
    pub svm: LiteSVM,
    pub program_id: Pubkey,
    pub current_slot: u64,
    pub current_time: i64,
}

impl TestEnv {
    pub fn new() -> Self {
        let program_id = auction_platform::id();
        let mut svm = LiteSVM::new();
        let bytes = include_bytes!(concat!(
            env!("CARGO_TARGET_TMPDIR"),
            "/../deploy/auction_platform.so"
        ));
        svm.add_program(program_id, bytes).unwrap();
        let mut env = Self {
            svm,
            program_id,
            current_slot: 100,
            current_time: BASE_TIME,
        };
        env.set_time(BASE_TIME);
        env
    }

    pub fn set_time(&mut self, unix_timestamp: i64) {
        self.current_slot += 1;
        self.current_time = unix_timestamp;
        self.svm.warp_to_slot(self.current_slot);
        let mut clock = self.svm.get_sysvar::<Clock>();
        clock.slot = self.current_slot;
        clock.unix_timestamp = unix_timestamp;
        self.svm.set_sysvar(&clock);
    }

    pub fn advance_time(&mut self, delta_seconds: i64) {
        let next = self.current_time + delta_seconds;
        self.set_time(next);
    }

    pub fn new_user(&mut self, lamports: u64) -> Keypair {
        let kp = Keypair::new();
        if lamports > 0 {
            self.svm.airdrop(&kp.pubkey(), lamports).unwrap();
        }
        kp
    }

    pub fn balance(&self, pubkey: &Pubkey) -> u64 {
        self.svm
            .get_account(pubkey)
            .map(|a| a.lamports)
            .unwrap_or(0)
    }

    pub fn account_exists(&self, pubkey: &Pubkey) -> bool {
        self.svm
            .get_account(pubkey)
            .map(|a| !a.data.is_empty() && a.owner == self.program_id)
            .unwrap_or(false)
    }

    pub fn rent_min(&self, data_len: usize) -> u64 {
        self.svm.minimum_balance_for_rent_exemption(data_len)
    }

    pub fn group_pda(&self, seller: &Pubkey, group_id: u64) -> Pubkey {
        Pubkey::find_program_address(
            &[GROUP_SEED, seller.as_ref(), &group_id.to_le_bytes()],
            &self.program_id,
        )
        .0
    }

    pub fn member_pda(&self, group: &Pubkey, bidder: &Pubkey) -> Pubkey {
        Pubkey::find_program_address(
            &[MEMBER_SEED, group.as_ref(), bidder.as_ref()],
            &self.program_id,
        )
        .0
    }

    pub fn auction_pda(&self, seller: &Pubkey, auction_id: u64) -> Pubkey {
        Pubkey::find_program_address(
            &[AUCTION_SEED, seller.as_ref(), &auction_id.to_le_bytes()],
            &self.program_id,
        )
        .0
    }

    pub fn asset_pda(&self, auction: &Pubkey, asset_id: u64) -> Pubkey {
        Pubkey::find_program_address(
            &[ASSET_SEED, auction.as_ref(), &asset_id.to_le_bytes()],
            &self.program_id,
        )
        .0
    }

    pub fn bid_pda(&self, asset: &Pubkey, bidder: &Pubkey) -> Pubkey {
        Pubkey::find_program_address(
            &[BID_SEED, asset.as_ref(), bidder.as_ref()],
            &self.program_id,
        )
        .0
    }

    pub fn vault_pda(&self, asset: &Pubkey) -> Pubkey {
        Pubkey::find_program_address(&[VAULT_SEED, asset.as_ref()], &self.program_id).0
    }

    pub fn send_ix(
        &mut self,
        ix: Instruction,
        payer: &Keypair,
        signers: &[&Keypair],
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        self.svm.expire_blockhash();
        let blockhash = self.svm.latest_blockhash();
        let msg = Message::new_with_blockhash(&[ix], Some(&payer.pubkey()), &blockhash);
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
        self.svm.send_transaction(tx)
    }

    pub fn send_raw_sol(
        &mut self,
        from: &Keypair,
        to: &Pubkey,
        lamports: u64,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let mut data = Vec::with_capacity(12);
        data.extend_from_slice(&2u32.to_le_bytes()); // SystemInstruction::Transfer
        data.extend_from_slice(&lamports.to_le_bytes());
        let ix = Instruction::new_with_bytes(
            system_program::ID,
            &data,
            vec![
                anchor_lang::prelude::AccountMeta::new(from.pubkey(), true),
                anchor_lang::prelude::AccountMeta::new(*to, false),
            ],
        );
        self.send_ix(ix, from, &[from])
    }

    pub fn create_group(
        &mut self,
        seller: &Keypair,
        group_id: u64,
        entry_deposit: u64,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let group = self.group_pda(&seller.pubkey(), group_id);
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::CreateGroup {
                group_id,
                entry_deposit,
            }
            .data(),
            auction_platform::accounts::CreateGroup {
                seller: seller.pubkey(),
                group,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, seller, &[seller])
    }

    pub fn join_group(
        &mut self,
        bidder: &Keypair,
        group: Pubkey,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let membership = self.member_pda(&group, &bidder.pubkey());
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::JoinGroup {}.data(),
            auction_platform::accounts::JoinGroup {
                bidder: bidder.pubkey(),
                group,
                membership,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, bidder, &[bidder])
    }

    pub fn leave_group(
        &mut self,
        signer: &Keypair,
        group: Pubkey,
        membership_override: Option<Pubkey>,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let membership =
            membership_override.unwrap_or_else(|| self.member_pda(&group, &signer.pubkey()));
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::LeaveGroup {}.data(),
            auction_platform::accounts::LeaveGroup {
                bidder: signer.pubkey(),
                group,
                membership,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, signer, &[signer])
    }

    pub fn create_auction(
        &mut self,
        seller: &Keypair,
        auction_id: u64,
        visibility: Visibility,
        group: Option<Pubkey>,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let auction = self.auction_pda(&seller.pubkey(), auction_id);
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::CreateAuction {
                auction_id,
                visibility,
            }
            .data(),
            auction_platform::accounts::CreateAuction {
                seller: seller.pubkey(),
                auction,
                group,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, seller, &[seller])
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_asset(
        &mut self,
        seller: &Keypair,
        auction: Pubkey,
        asset_id: u64,
        starting_price: u64,
        min_increment: u64,
        start_time: i64,
        end_time: i64,
        description_uri: String,
        description_hash: [u8; 32],
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let asset = self.asset_pda(&auction, asset_id);
        let vault = self.vault_pda(&asset);
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::AddAsset {
                asset_id,
                starting_price,
                min_increment,
                start_time,
                end_time,
                description_uri,
                description_hash,
            }
            .data(),
            auction_platform::accounts::AddAsset {
                seller: seller.pubkey(),
                auction,
                asset,
                vault,
                clock: CLOCK_ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, seller, &[seller])
    }

    pub fn remove_asset(
        &mut self,
        seller: &Keypair,
        auction: Pubkey,
        asset: Pubkey,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let vault = self.vault_pda(&asset);
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::RemoveAsset {}.data(),
            auction_platform::accounts::RemoveAsset {
                seller: seller.pubkey(),
                auction,
                asset,
                vault,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, seller, &[seller])
    }

    pub fn place_bid(
        &mut self,
        bidder: &Keypair,
        auction: Pubkey,
        asset: Pubkey,
        target_bid: u64,
        previous_bid: Option<Pubkey>,
        membership: Option<Pubkey>,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let vault = self.vault_pda(&asset);
        let bid = self.bid_pda(&asset, &bidder.pubkey());
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::PlaceBid { target_bid }.data(),
            auction_platform::accounts::PlaceBid {
                bidder: bidder.pubkey(),
                auction,
                asset,
                vault,
                bid,
                previous_bid,
                membership,
                clock: CLOCK_ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, bidder, &[bidder])
    }

    pub fn settle_asset(
        &mut self,
        caller: &Keypair,
        auction: Pubkey,
        seller: Pubkey,
        asset: Pubkey,
        winner: Option<Pubkey>,
        winner_bid: Option<Pubkey>,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let vault = self.vault_pda(&asset);
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::SettleAsset {}.data(),
            auction_platform::accounts::SettleAsset {
                caller: caller.pubkey(),
                auction,
                seller,
                asset,
                vault,
                winner,
                winner_bid,
                clock: CLOCK_ID,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, caller, &[caller])
    }

    pub fn withdraw_refund(
        &mut self,
        signer: &Keypair,
        asset: Pubkey,
        bid_override: Option<Pubkey>,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let vault = self.vault_pda(&asset);
        let bid = bid_override.unwrap_or_else(|| self.bid_pda(&asset, &signer.pubkey()));
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::WithdrawRefund {}.data(),
            auction_platform::accounts::WithdrawRefund {
                bidder: signer.pubkey(),
                asset,
                vault,
                bid,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, signer, &[signer])
    }

    pub fn close_settled_asset(
        &mut self,
        seller: &Keypair,
        auction: Pubkey,
        asset: Pubkey,
    ) -> Result<TransactionMetadata, FailedTransactionMetadata> {
        let vault = self.vault_pda(&asset);
        let ix = Instruction::new_with_bytes(
            self.program_id,
            &auction_platform::instruction::CloseSettledAsset {}.data(),
            auction_platform::accounts::CloseSettledAsset {
                seller: seller.pubkey(),
                auction,
                asset,
                vault,
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        self.send_ix(ix, seller, &[seller])
    }

    pub fn get_group(&self, pubkey: &Pubkey) -> Group {
        let acc = self.svm.get_account(pubkey).unwrap();
        let mut data: &[u8] = &acc.data;
        Group::try_deserialize(&mut data).unwrap()
    }

    pub fn get_membership(&self, pubkey: &Pubkey) -> Membership {
        let acc = self.svm.get_account(pubkey).unwrap();
        let mut data: &[u8] = &acc.data;
        Membership::try_deserialize(&mut data).unwrap()
    }

    pub fn get_auction(&self, pubkey: &Pubkey) -> Auction {
        let acc = self.svm.get_account(pubkey).unwrap();
        let mut data: &[u8] = &acc.data;
        Auction::try_deserialize(&mut data).unwrap()
    }

    pub fn get_asset(&self, pubkey: &Pubkey) -> Asset {
        let acc = self.svm.get_account(pubkey).unwrap();
        let mut data: &[u8] = &acc.data;
        Asset::try_deserialize(&mut data).unwrap()
    }

    pub fn get_bid(&self, pubkey: &Pubkey) -> Bid {
        let acc = self.svm.get_account(pubkey).unwrap();
        let mut data: &[u8] = &acc.data;
        Bid::try_deserialize(&mut data).unwrap()
    }
}

pub fn assert_err(
    res: Result<TransactionMetadata, FailedTransactionMetadata>,
    expected: AuctionError,
) {
    let err = res.expect_err("expected transaction to fail");
    let expected_code = u32::from(expected);
    let dbg_str = format!("{:?}", err.err);
    assert!(
        dbg_str.contains(&format!("Custom({expected_code})")),
        "expected Custom({expected_code}) for {expected:?}, got: {dbg_str}, logs: {:?}",
        err.meta.logs
    );
}
