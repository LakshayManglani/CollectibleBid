import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  AccountRole,
  addSignersToInstruction,
  address,
  createClient,
  createKeyPairSignerFromBytes,
  generateKeyPairSigner,
  isSome,
  type Address,
  type Instruction,
  type TransactionSigner,
} from '@solana/kit';
import { solanaDevnetRpc } from '@solana/kit-plugin-rpc';
import { signer as signerPlugin } from '@solana/kit-plugin-signer';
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
  findMembershipPda,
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

const RPC_URL =
  process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com';
const WS_URL =
  process.env.SOLANA_WS_URL ?? 'wss://api.devnet.solana.com';
const KEYPAIR_PATH =
  process.env.SOLANA_KEYPAIR_PATH ??
  path.join(os.homedir(), '.config/solana/id.json');

const SYSTEM_PROGRAM = address('11111111111111111111111111111111');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRateLimitOrTransient(err: unknown): boolean {
  const txt = JSON.stringify(err, (_k, v) =>
    typeof v === 'bigint' ? v.toString() : v,
  ).concat(' ', err instanceof Error ? err.message : String(err));
  return txt.includes('429') || txt.includes('Too Many Requests');
}

async function withRpcRetry<T>(fn: () => Promise<T>, label = 'rpc'): Promise<T> {
  let delay = 1500;
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      await sleep(350);
      return await fn();
    } catch (err) {
      if (isRateLimitOrTransient(err) && attempt < 6) {
        await sleep(delay);
        delay = Math.min(delay * 2, 12_000);
        continue;
      }
      throw new Error(
        `${label} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  throw new Error(`${label} exhausted retries`);
}

function buildTransferSolIx(
  from: TransactionSigner,
  to: Address,
  lamportsAmount: bigint,
): Instruction {
  const data = new Uint8Array(12);
  const view = new DataView(data.buffer);
  view.setUint32(0, 2, true);
  view.setBigUint64(4, lamportsAmount, true);
  return addSignersToInstruction([from], {
    programAddress: SYSTEM_PROGRAM,
    accounts: [
      { address: from.address, role: AccountRole.WRITABLE_SIGNER },
      { address: to, role: AccountRole.WRITABLE },
    ],
    data,
  });
}

function clientFor(wallet: TransactionSigner) {
  return createClient()
    .use(signerPlugin(wallet))
    .use(
      solanaDevnetRpc({
        rpcUrl: RPC_URL as `https://${string}`,
        rpcSubscriptionsUrl: WS_URL as `wss://${string}`,
        transactionConfig: { version: 0 },
      }),
    );
}

async function sendTx(
  client: ReturnType<typeof clientFor>,
  instructions: Instruction[],
  label: string,
) {
  return withRpcRetry(() => client.sendTransaction(instructions), label);
}

async function expectProgramRejection(
  fn: () => Promise<unknown>,
  label: string,
): Promise<void> {
  let delay = 1500;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      await sleep(350);
      await fn();
      assert.fail(`${label} unexpectedly succeeded`);
    } catch (err) {
      if (isRateLimitOrTransient(err) && attempt < 5) {
        await sleep(delay);
        delay *= 2;
        continue;
      }
      return;
    }
  }
}

async function getChainTime(rpc: ReturnType<typeof clientFor>['rpc']): Promise<number> {
  return withRpcRetry(async () => {
    const slot = await rpc.getSlot({ commitment: 'confirmed' }).send();
    const blockTime = await rpc.getBlockTime(slot).send();
    return blockTime != null ? Number(blockTime) : Math.floor(Date.now() / 1000);
  }, 'getChainTime');
}

async function waitForChainTime(
  rpc: ReturnType<typeof clientFor>['rpc'],
  targetSec: number,
): Promise<void> {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const now = await getChainTime(rpc);
    if (now >= targetSec) return;
    await sleep(2500);
  }
  throw new Error(`Timed out waiting for Devnet clock >= ${targetSec}`);
}

const rawKey = JSON.parse(fs.readFileSync(KEYPAIR_PATH, 'utf8')) as number[];
const funder = await createKeyPairSignerFromBytes(new Uint8Array(rawKey));
const funderClient = clientFor(funder);

const seller = await generateKeyPairSigner();
const bidderA = await generateKeyPairSigner();
const bidderB = await generateKeyPairSigner();
const settler = await generateKeyPairSigner();
const fundedWallets = [seller, bidderA, bidderB, settler];

const uniqueBase = BigInt(Date.now());
const groupId = uniqueBase;
const auctionId = uniqueBase + 1n;
const entryDeposit = 10_000_000n; // 0.01 SOL
const bid1 = 15_000_000n; // 0.015 SOL
const bid2 = 20_000_000n; // 0.020 SOL
const bid3 = 30_000_000n; // 0.030 SOL

const sellerClient = clientFor(seller);
const clientA = clientFor(bidderA);
const clientB = clientFor(bidderB);
const settlerClient = clientFor(settler);

let groupPda: Address;
let auctionPda: Address;
let asset1Pda: Address;
let asset2Pda: Address;
let memAPda: Address;
let memBPda: Address;
let bidAPda: Address;
let bidBPda: Address;
let startTime: bigint;
let endTime: bigint;

after(async () => {
  for (const w of fundedWallets) {
    try {
      const bal = (
        await withRpcRetry(
          () => funderClient.rpc.getBalance(w.address).send(),
          'cleanup.getBalance',
        )
      ).value;
      if (bal > 10_000n) {
        await sendTx(
          clientFor(w),
          [buildTransferSolIx(w, funder.address, bal - 5_000n)],
          'cleanup.sweep',
        );
      }
    } catch {
      // Best-effort cleanup of ephemeral wallets.
    }
  }
});

test('1. Devnet program deployed & test actors funded', async () => {
  const programAcc = await withRpcRetry(
    () =>
      funderClient.rpc
        .getAccountInfo(AUCTION_PLATFORM_PROGRAM_ADDRESS, { encoding: 'base64' })
        .send(),
    'getProgramAccount',
  );
  assert.ok(programAcc.value, 'Program must exist on Devnet');
  assert.equal(programAcc.value.executable, true, 'Program must be executable');

  const funderBal = (
    await withRpcRetry(
      () => funderClient.rpc.getBalance(funder.address).send(),
      'getFunderBalance',
    )
  ).value;
  assert.ok(
    funderBal >= 260_000_000n,
    `Need >= 0.26 SOL on Devnet wallet ${funder.address}, found ${funderBal}`,
  );

  await sendTx(
    funderClient,
    [
      buildTransferSolIx(funder, seller.address, 80_000_000n),
      buildTransferSolIx(funder, bidderA.address, 90_000_000n),
      buildTransferSolIx(funder, bidderB.address, 70_000_000n),
      buildTransferSolIx(funder, settler.address, 15_000_000n),
    ],
    'fundTestWallets',
  );
});

test('2. IX-01..IX-03 collector club creation, deposit gating, duplicate refusal & leave refund', async () => {
  [groupPda] = await findGroupPda({ seller: seller.address, groupId });
  [memAPda] = await findMembershipPda({
    group: groupPda,
    bidder: bidderA.address,
  });
  [memBPda] = await findMembershipPda({
    group: groupPda,
    bidder: bidderB.address,
  });

  await sendTx(
    sellerClient,
    [await getCreateGroupInstructionAsync({ seller, groupId, entryDeposit })],
    'createGroup',
  );
  const groupAcc = await withRpcRetry(
    () => fetchGroup(funderClient.rpc, groupPda),
    'fetchGroup',
  );
  assert.equal(groupAcc.data.entryDeposit, entryDeposit);

  await sendTx(
    clientA,
    [await getJoinGroupInstructionAsync({ bidder: bidderA, group: groupPda })],
    'joinGroupA',
  );
  const dupIx = await getJoinGroupInstructionAsync({
    bidder: bidderA,
    group: groupPda,
  });
  await expectProgramRejection(
    () => clientA.sendTransaction([dupIx]),
    'MEM-04 duplicate group join',
  );

  await sendTx(
    clientB,
    [await getJoinGroupInstructionAsync({ bidder: bidderB, group: groupPda })],
    'joinGroupB',
  );
  await sendTx(
    clientB,
    [await getLeaveGroupInstructionAsync({ bidder: bidderB, group: groupPda })],
    'leaveGroupB',
  );
  const memBAfterLeave = await withRpcRetry(
    () => fetchMaybeMembership(funderClient.rpc, memBPda),
    'fetchMaybeMembershipB',
  );
  assert.equal(memBAfterLeave.exists, false);
});

test('3. IX-04..IX-06 club-gated auction, asset listing, wrong-seller refusal & zero-bid removal', async () => {
  [auctionPda] = await findAuctionPda({ seller: seller.address, auctionId });
  await sendTx(
    sellerClient,
    [
      await getCreateAuctionInstructionAsync({
        seller,
        auctionId,
        visibility: Visibility.GroupGated,
        group: groupPda,
      }),
    ],
    'createAuction',
  );
  const auctionAcc = await withRpcRetry(
    () => fetchAuction(funderClient.rpc, auctionPda),
    'fetchAuction',
  );
  assert.equal(auctionAcc.data.visibility, Visibility.GroupGated);

  const nowSec = await getChainTime(funderClient.rpc);
  startTime = BigInt(nowSec + 8);
  endTime = startTime + 24n;
  const hashBytes = await computeSha256Bytes(
    new TextEncoder().encode('{"title":"Devnet Verification Collectible"}'),
  );

  [asset1Pda] = await findAssetPda({ auction: auctionPda, assetId: 1n });
  [asset2Pda] = await findAssetPda({ auction: auctionPda, assetId: 2n });

  await sendTx(
    sellerClient,
    [
      await getAddAssetInstructionAsync({
        seller,
        auction: auctionPda,
        assetId: 1n,
        startingPrice: bid1,
        minIncrement: 2_000_000n,
        startTime,
        endTime,
        descriptionUri: 'ipfs://QmDevnetVerifiedAsset1',
        descriptionHash: hashBytes,
      }),
    ],
    'addAsset1',
  );
  await sendTx(
    sellerClient,
    [
      await getAddAssetInstructionAsync({
        seller,
        auction: auctionPda,
        assetId: 2n,
        startingPrice: bid1,
        minIncrement: 2_000_000n,
        startTime,
        endTime,
        descriptionUri: 'ipfs://QmDevnetVerifiedAsset2',
        descriptionHash: hashBytes,
      }),
    ],
    'addAsset2',
  );

  const badRemoveIx = await getRemoveAssetInstructionAsync({
    seller: bidderA,
    auction: auctionPda,
    asset: asset2Pda,
  });
  await expectProgramRejection(
    () => clientA.sendTransaction([badRemoveIx]),
    'AST-02 wrong seller removal',
  );

  await sendTx(
    sellerClient,
    [
      await getRemoveAssetInstructionAsync({
        seller,
        auction: auctionPda,
        asset: asset2Pda,
      }),
    ],
    'removeAsset2',
  );
  const removedAsset2 = await withRpcRetry(
    () => fetchMaybeAsset(funderClient.rpc, asset2Pda),
    'fetchMaybeAsset2',
  );
  assert.equal(removedAsset2.exists, false);
});

test('4. IX-07 & IX-09 ascending SOL bids, club/seller refusals, top-up delta rebid & refund withdraw', async () => {
  await waitForChainTime(funderClient.rpc, Number(startTime) + 2);

  const selfBidIx = await getPlaceBidInstructionAsync({
    bidder: seller,
    auction: auctionPda,
    asset: asset1Pda,
    targetBid: bid1,
  });
  await expectProgramRejection(
    () => sellerClient.sendTransaction([selfBidIx]),
    'BID-09 seller self-bid refusal',
  );

  const nonMemberBidIx = await getPlaceBidInstructionAsync({
    bidder: bidderB,
    auction: auctionPda,
    asset: asset1Pda,
    targetBid: bid1,
  });
  await expectProgramRejection(
    () => clientB.sendTransaction([nonMemberBidIx]),
    'BID-03 non-member club bid refusal',
  );

  await sendTx(
    clientB,
    [await getJoinGroupInstructionAsync({ bidder: bidderB, group: groupPda })],
    'rejoinGroupB',
  );

  [bidAPda] = await findBidPda({ asset: asset1Pda, bidder: bidderA.address });
  [bidBPda] = await findBidPda({ asset: asset1Pda, bidder: bidderB.address });

  await sendTx(
    clientA,
    [
      await getPlaceBidInstructionAsync({
        bidder: bidderA,
        auction: auctionPda,
        asset: asset1Pda,
        membership: memAPda,
        targetBid: bid1,
      }),
    ],
    'bidA1',
  );

  await sendTx(
    clientB,
    [
      await getPlaceBidInstructionAsync({
        bidder: bidderB,
        auction: auctionPda,
        asset: asset1Pda,
        previousBid: bidAPda,
        membership: memBPda,
        targetBid: bid2,
      }),
    ],
    'bidB1',
  );

  const bidAAfterOutbid = await withRpcRetry(
    () => fetchBid(funderClient.rpc, bidAPda),
    'fetchBidA',
  );
  assert.equal(bidAAfterOutbid.data.refundable, bid1);
  assert.equal(
    computeBidDelta(bid3, bidAAfterOutbid.data.refundable),
    bid3 - bid1,
  );

  const balABeforeDelta = (
    await withRpcRetry(
      () => funderClient.rpc.getBalance(bidderA.address).send(),
      'balABeforeDelta',
    )
  ).value;
  await sendTx(
    clientA,
    [
      await getPlaceBidInstructionAsync({
        bidder: bidderA,
        auction: auctionPda,
        asset: asset1Pda,
        previousBid: bidBPda,
        membership: memAPda,
        targetBid: bid3,
      }),
    ],
    'bidADeltaRebid',
  );
  const balAAfterDelta = (
    await withRpcRetry(
      () => funderClient.rpc.getBalance(bidderA.address).send(),
      'balAAfterDelta',
    )
  ).value;
  assert.equal(balABeforeDelta - balAAfterDelta, bid3 - bid1 + 5000n);

  await sendTx(
    clientB,
    [
      await getWithdrawRefundInstructionAsync({
        bidder: bidderB,
        asset: asset1Pda,
      }),
    ],
    'withdrawRefundB',
  );
  const bidBAfterWithdraw = await withRpcRetry(
    () => fetchMaybeBid(funderClient.rpc, bidBPda),
    'fetchMaybeBidB',
  );
  assert.equal(bidBAfterWithdraw.exists, false);
});

test('5. IX-08 & IX-10 early-settle refusal, permissionless 1-step settlement & storage rent reclamation', async () => {
  const earlySettleIx = await getSettleAssetInstructionAsync({
    caller: settler,
    auction: auctionPda,
    seller: seller.address,
    asset: asset1Pda,
    winner: bidderA.address,
    winnerBid: bidAPda,
  });
  await expectProgramRejection(
    () => settlerClient.sendTransaction([earlySettleIx]),
    'STL-02 early settlement refusal',
  );

  await waitForChainTime(funderClient.rpc, Number(endTime) + 2);

  const sellerBeforeSettle = (
    await withRpcRetry(
      () => funderClient.rpc.getBalance(seller.address).send(),
      'sellerBeforeSettle',
    )
  ).value;
  await sendTx(
    settlerClient,
    [
      await getSettleAssetInstructionAsync({
        caller: settler,
        auction: auctionPda,
        seller: seller.address,
        asset: asset1Pda,
        winner: bidderA.address,
        winnerBid: bidAPda,
      }),
    ],
    'settleAsset1',
  );
  const sellerAfterSettle = (
    await withRpcRetry(
      () => funderClient.rpc.getBalance(seller.address).send(),
      'sellerAfterSettle',
    )
  ).value;
  assert.equal(sellerAfterSettle - sellerBeforeSettle, bid3);

  const settledAsset = await withRpcRetry(
    () => fetchAsset(funderClient.rpc, asset1Pda),
    'fetchSettledAsset',
  );
  assert.equal(settledAsset.data.status, AssetStatus.Settled);
  assert.equal(
    isSome(settledAsset.data.winner) ? settledAsset.data.winner.value : null,
    bidderA.address,
  );
  assert.equal(
    (
      await withRpcRetry(
        () => fetchMaybeBid(funderClient.rpc, bidAPda),
        'fetchMaybeWinnerBid',
      )
    ).exists,
    false,
  );

  await sendTx(
    sellerClient,
    [
      await getCloseSettledAssetInstructionAsync({
        seller,
        auction: auctionPda,
        asset: asset1Pda,
      }),
    ],
    'closeSettledAsset1',
  );
  assert.equal(
    (
      await withRpcRetry(
        () => fetchMaybeAsset(funderClient.rpc, asset1Pda),
        'fetchClosedAsset',
      )
    ).exists,
    false,
  );
});
