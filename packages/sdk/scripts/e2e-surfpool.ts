import assert from 'node:assert/strict';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createClient,
  generateKeyPairSigner,
  isSome,
  lamports,
  type TransactionSigner,
} from '@solana/kit';
import { signer as signerPlugin } from '@solana/kit-plugin-signer';
import { solanaLocalRpc } from '@solana/kit-plugin-rpc';
import { surfpool } from '@solana/surfpool/kit';
import {
  AUCTION_PLATFORM_PROGRAM_ADDRESS,
  AssetStatus,
  Visibility,
  computeBidDelta,
  computeSha256Bytes,
  fetchAsset,
  fetchAuction,
  fetchBid,
  fetchGroup,
  fetchMaybeAsset,
  fetchMaybeBid,
  fetchMaybeMembership,
  findAssetPda,
  findAuctionPda,
  findBidPda,
  findGroupPda,
  getAddAssetInstructionAsync,
  getCloseSettledAssetInstructionAsync,
  getCreateAuctionInstructionAsync,
  getCreateGroupInstructionAsync,
  getJoinGroupInstructionAsync,
  getLeaveGroupInstructionAsync,
  getPlaceBidInstructionAsync,
  getRemoveAssetInstructionAsync,
  getSettleAssetInstructionAsync,
  getWithdrawRefundInstructionAsync,
} from '../src/index';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const soPath = path.resolve(
  __dirname,
  '../../../target/deploy/auction_platform.so',
);
const SOL = 1_000_000_000n;

const bootClient = await createClient().use(
  surfpool({ surfnet: { offline: true } }),
);

after(() => {
  bootClient.surfnet.stop();
});

function clientFor(wallet: TransactionSigner) {
  return createClient()
    .use(signerPlugin(wallet))
    .use(
      solanaLocalRpc({
        rpcUrl: bootClient.rpcUrl as `http://${string}`,
        rpcSubscriptionsUrl: bootClient.wsUrl as `ws://${string}`,
        transactionConfig: { version: 0 },
      }),
    );
}

test('full 10-instruction Codama SDK E2E lifecycle on Surfpool', async () => {
  bootClient.surfnet.deploy({
    programId: AUCTION_PLATFORM_PROGRAM_ADDRESS,
    soPath,
  });

  const seller = await generateKeyPairSigner();
  const bidderA = await generateKeyPairSigner();
  const bidderB = await generateKeyPairSigner();
  const settler = await generateKeyPairSigner();

  for (const w of [seller, bidderA, bidderB, settler]) {
    bootClient.surfnet.fundSol(w.address, Number(10n * SOL));
  }

  const sellerClient = clientFor(seller);
  const clientA = clientFor(bidderA);
  const clientB = clientFor(bidderB);
  const settlerClient = clientFor(settler);

  // 1. IX-01 create_group
  const groupId = 1n;
  const entryDeposit = SOL / 5n; // 0.2 SOL
  const [groupPda] = await findGroupPda({ seller: seller.address, groupId });
  await sellerClient.sendTransaction([
    await getCreateGroupInstructionAsync({
      seller,
      groupId,
      entryDeposit,
    }),
  ]);
  const groupAcc = await fetchGroup(bootClient.rpc, groupPda);
  assert.equal(groupAcc.data.entryDeposit, entryDeposit);

  // 2. IX-02 join_group
  await clientA.sendTransaction([
    await getJoinGroupInstructionAsync({ bidder: bidderA, group: groupPda }),
  ]);
  await clientB.sendTransaction([
    await getJoinGroupInstructionAsync({ bidder: bidderB, group: groupPda }),
  ]);

  // 3. IX-04 create_auction (GroupGated)
  const auctionId = 10n;
  const [auctionPda] = await findAuctionPda({
    seller: seller.address,
    auctionId,
  });
  await sellerClient.sendTransaction([
    await getCreateAuctionInstructionAsync({
      seller,
      auctionId,
      visibility: Visibility.GroupGated,
      group: groupPda,
    }),
  ]);
  const auctionAcc = await fetchAuction(bootClient.rpc, auctionPda);
  assert.equal(auctionAcc.data.visibility, Visibility.GroupGated);

  // 4. IX-05 add_asset (x2) & IX-06 remove_asset
  const slot = await bootClient.rpc.getSlot().send();
  const chainTime = Number(await bootClient.rpc.getBlockTime(slot).send());
  const startTime = BigInt(chainTime + 60);
  const endTime = startTime + 600n;
  const hashBytes = await computeSha256Bytes(
    new TextEncoder().encode('{"title":"PSA 9 Charizard"}'),
  );

  const [asset1Pda] = await findAssetPda({ auction: auctionPda, assetId: 1n });
  const [asset2Pda] = await findAssetPda({ auction: auctionPda, assetId: 2n });

  await sellerClient.sendTransaction([
    await getAddAssetInstructionAsync({
      seller,
      auction: auctionPda,
      assetId: 1n,
      startingPrice: SOL,
      minIncrement: SOL / 10n,
      startTime,
      endTime,
      descriptionUri: 'ipfs://bafytestcid1',
      descriptionHash: hashBytes,
    }),
  ]);
  await sellerClient.sendTransaction([
    await getAddAssetInstructionAsync({
      seller,
      auction: auctionPda,
      assetId: 2n,
      startingPrice: SOL,
      minIncrement: SOL / 10n,
      startTime,
      endTime,
      descriptionUri: 'ipfs://bafytestcid2',
      descriptionHash: hashBytes,
    }),
  ]);
  await sellerClient.sendTransaction([
    await getRemoveAssetInstructionAsync({
      seller,
      auction: auctionPda,
      asset: asset2Pda,
    }),
  ]);
  assert.equal((await fetchMaybeAsset(bootClient.rpc, asset2Pda)).exists, false);

  // 5. Warp to active window & test IX-07 place_bid + top-up delta bidding
  bootClient.surfnet.timeTravelToTimestamp(Number(startTime + 5n) * 1000);

  const [bidAPda] = await findBidPda({
    asset: asset1Pda,
    bidder: bidderA.address,
  });
  const [bidBPda] = await findBidPda({
    asset: asset1Pda,
    bidder: bidderB.address,
  });

  await clientA.sendTransaction([
    await getPlaceBidInstructionAsync({
      bidder: bidderA,
      auction: auctionPda,
      asset: asset1Pda,
      membership: (
        await (
          await import('../src/index')
        ).findMembershipPda({ group: groupPda, bidder: bidderA.address })
      )[0],
      targetBid: SOL,
    }),
  ]);

  await clientB.sendTransaction([
    await getPlaceBidInstructionAsync({
      bidder: bidderB,
      auction: auctionPda,
      asset: asset1Pda,
      previousBid: bidAPda,
      membership: (
        await (
          await import('../src/index')
        ).findMembershipPda({ group: groupPda, bidder: bidderB.address })
      )[0],
      targetBid: SOL + SOL / 2n,
    }),
  ]);

  const bidAAfterOutbid = await fetchBid(bootClient.rpc, bidAPda);
  assert.equal(bidAAfterOutbid.data.refundable, SOL);
  assert.equal(computeBidDelta(2n * SOL, bidAAfterOutbid.data.refundable), SOL);

  const balABeforeDelta = (
    await bootClient.rpc.getBalance(bidderA.address).send()
  ).value;

  await clientA.sendTransaction([
    await getPlaceBidInstructionAsync({
      bidder: bidderA,
      auction: auctionPda,
      asset: asset1Pda,
      previousBid: bidBPda,
      membership: (
        await (
          await import('../src/index')
        ).findMembershipPda({ group: groupPda, bidder: bidderA.address })
      )[0],
      targetBid: 2n * SOL,
    }),
  ]);

  const balAAfterDelta = (
    await bootClient.rpc.getBalance(bidderA.address).send()
  ).value;
  // Only ~1 SOL (+5000 lamports tx fee) left Bidder A's wallet!
  assert.equal(balABeforeDelta - balAAfterDelta, SOL + 5000n);

  // 6. IX-09 withdraw_refund & IX-03 leave_group for Bidder B
  await clientB.sendTransaction([
    await getWithdrawRefundInstructionAsync({
      bidder: bidderB,
      asset: asset1Pda,
    }),
  ]);
  assert.equal((await fetchMaybeBid(bootClient.rpc, bidBPda)).exists, false);

  await clientB.sendTransaction([
    await getLeaveGroupInstructionAsync({
      bidder: bidderB,
      group: groupPda,
    }),
  ]);
  const [memBPda] = await (
    await import('../src/index')
  ).findMembershipPda({ group: groupPda, bidder: bidderB.address });
  assert.equal((await fetchMaybeMembership(bootClient.rpc, memBPda)).exists, false);

  // 7. Warp past endTime -> IX-08 1-step settle_asset -> IX-10 close_settled_asset
  bootClient.surfnet.timeTravelToTimestamp(Number(endTime + 10n) * 1000);

  const sellerBeforeSettle = (
    await bootClient.rpc.getBalance(seller.address).send()
  ).value;

  await settlerClient.sendTransaction([
    await getSettleAssetInstructionAsync({
      caller: settler,
      auction: auctionPda,
      seller: seller.address,
      asset: asset1Pda,
      winner: bidderA.address,
      winnerBid: bidAPda,
    }),
  ]);

  const sellerAfterSettle = (
    await bootClient.rpc.getBalance(seller.address).send()
  ).value;
  assert.equal(sellerAfterSettle - sellerBeforeSettle, 2n * SOL);

  const settledAsset = await fetchAsset(bootClient.rpc, asset1Pda);
  assert.equal(settledAsset.data.status, AssetStatus.Settled);
  assert.equal(
    isSome(settledAsset.data.winner) ? settledAsset.data.winner.value : null,
    bidderA.address,
  );
  assert.equal((await fetchMaybeBid(bootClient.rpc, bidAPda)).exists, false);

  await sellerClient.sendTransaction([
    await getCloseSettledAssetInstructionAsync({
      seller,
      auction: auctionPda,
      asset: asset1Pda,
    }),
  ]);
  assert.equal((await fetchMaybeAsset(bootClient.rpc, asset1Pda)).exists, false);
});
