'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { address, isSome } from '@solana/kit';
import { useClient } from '@solana/react';
import { useTrackedDataSWR } from '@solana/react/swr';
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react';
import {
  AssetStatus,
  Visibility,
  computeBidDelta,
  findBidPda,
  findMembershipPda,
  getAssetDecoder,
  getPlaceBidInstructionAsync,
  getSettleAssetInstructionAsync,
  getWithdrawRefundInstructionAsync,
  type Asset,
} from '@auction/sdk';
import {
  AlertTriangle,
  Clock,
  Lock,
  PackageCheck,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { AppClient } from '@/app/providers';
import { useToast } from '@/components/ToastProvider';
import {
  Badge,
  Button,
  Card,
  Input,
  Label,
  Textarea,
} from '@/components/ui/primitives';
import { useAuctionTx } from '@/hooks/useAuctionTx';
import { useChainClockOffset, useProgramData } from '@/hooks/useProgramData';
import { useWalletAuth } from '@/hooks/useWalletAuth';
import { fetchAndVerifyMetadata, type CollectibleMetadata } from '@/lib/metadata';
import {
  SOLANA_CLUSTER,
  decodeBase64,
  formatSol,
  shortenAddress,
  solStringToLamports,
} from '@/lib/solana';

function formatCountdown(secondsLeft: number): string {
  if (secondsLeft <= 0) return 'Ended';
  const d = Math.floor(secondsLeft / 86400);
  const h = Math.floor((secondsLeft % 86400) / 3600);
  const m = Math.floor((secondsLeft % 3600) / 60);
  const s = secondsLeft % 60;
  if (d > 0) return `${d}d ${h}h ${m}m ${s}s`;
  return `${h}h ${m}m ${s}s`;
}

export default function AssetDetailPage() {
  const params = useParams<{ address: string }>();
  const assetAddr = address(params.address);
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const { notify } = useToast();
  const { data: programData, mutate } = useProgramData();
  const clockOffset = useChainClockOffset();
  const { previewAndSend, txModal, isBusy } = useAuctionTx();
  const { signAuthChallenge, isSigning } = useWalletAuth();

  const [nowLocal, setNowLocal] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNowLocal(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  const nowSec = nowLocal + clockOffset;

  // Live tracked subscription on the Asset PDA (O2.2)
  const assetSpec = useMemo(
    () => ({
      initialValueSource: client.rpc.getAccountInfo(assetAddr, {
        encoding: 'base64',
        commitment: 'confirmed',
      }),
      initialValueMapper: (account: { data: [string, string] } | null): Asset | null => {
        if (!account) return null;
        return getAssetDecoder().decode(decodeBase64(account.data[0]));
      },
      streamSource: client.rpcSubscriptions.accountNotifications(assetAddr, {
        encoding: 'base64',
        commitment: 'confirmed',
      }),
      streamValueMapper: (account: { data: [string, string] }): Asset | null => {
        if (!account?.data?.[0]) return null;
        return getAssetDecoder().decode(decodeBase64(account.data[0]));
      },
    }),
    [client.rpc, client.rpcSubscriptions, assetAddr],
  );

  const { data: liveAssetResp, error: assetErr } = useTrackedDataSWR(
    ['asset-live', SOLANA_CLUSTER, assetAddr],
    assetSpec,
  );
  const asset = liveAssetResp?.value ?? null;

  // Resolve parent Auction, user Bid, and Membership
  const auctionItem = useMemo(
    () =>
      asset
        ? programData?.auctions.find((a) => a.address === asset.auction) ?? null
        : null,
    [programData, asset],
  );

  const walletAddr = connected?.account.address;

  const userBid = useMemo(() => {
    if (!walletAddr) return null;
    return (
      programData?.bids.find(
        (b) => b.data.asset === assetAddr && b.data.bidder === walletAddr,
      )?.data ?? null
    );
  }, [programData, assetAddr, walletAddr]);

  const userMembership = useMemo(() => {
    if (!walletAddr || !auctionItem || !isSome(auctionItem.data.group)) {
      return null;
    }
    const groupAddr = auctionItem.data.group.value;
    return (
      programData?.memberships.find(
        (m) => m.data.group === groupAddr && m.data.bidder === walletAddr,
      )?.data ?? null
    );
  }, [programData, auctionItem, walletAddr]);

  // Toast alert when outbid or won live (O3.2)
  const prevHighestRef = useRef<{ bidder: string | null; status: AssetStatus } | null>(
    null,
  );
  useEffect(() => {
    if (!asset) return;
    const curBidder = isSome(asset.highestBidder) ? asset.highestBidder.value : null;
    const prev = prevHighestRef.current;
    if (prev && walletAddr) {
      if (prev.bidder === walletAddr && curBidder && curBidder !== walletAddr) {
        notify({
          title: 'You were outbid!',
          description: `New highest bid is ${formatSol(asset.highestBid)}. Top up or withdraw your refund.`,
          kind: 'info',
        });
      }
      if (
        prev.status === AssetStatus.Open &&
        asset.status === AssetStatus.Settled &&
        isSome(asset.winner) &&
        asset.winner.value === walletAddr
      ) {
        notify({
          title: 'You won this collectible!',
          description: 'Unlock private seller contact below to arrange delivery.',
          kind: 'success',
        });
      }
    }
    prevHighestRef.current = { bidder: curBidder, status: asset.status };
  }, [asset, walletAddr, notify]);

  // Fetch & verify IPFS metadata
  const [metaResult, setMetaResult] = useState<{
    metadata: CollectibleMetadata | null;
    verified: boolean;
    error?: string;
  } | null>(null);

  useEffect(() => {
    if (!asset) return;
    let active = true;
    fetchAndVerifyMetadata(asset.descriptionUri, asset.descriptionHash).then(
      (res) => {
        if (active) setMetaResult(res);
      },
    );
    return () => {
      active = false;
    };
  }, [asset?.descriptionUri, asset?.descriptionHash]);

  // Bid input auto-filled with min next bid
  const minNextLamports = useMemo(() => {
    if (!asset) return 0n;
    return isSome(asset.highestBidder)
      ? asset.highestBid + asset.minIncrement
      : asset.startingPrice;
  }, [asset]);

  const [bidInputSol, setBidInputSol] = useState('');
  useEffect(() => {
    if (minNextLamports > 0n) {
      const whole = minNextLamports / 1_000_000_000n;
      const frac = (minNextLamports % 1_000_000_000n)
        .toString()
        .padStart(9, '0')
        .replace(/0+$/, '');
      setBidInputSol(frac ? `${whole}.${frac}` : whole.toString());
    }
  }, [minNextLamports]);

  // Fulfillment state (O3.3)
  const [unlockedData, setUnlockedData] = useState<{
    role: 'winner' | 'seller';
    sellerContact: string | null;
    shipping: {
      shippingName: string;
      shippingAddress: string;
      notes: string | null;
    } | null;
  } | null>(null);
  const [shippingName, setShippingName] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingNotes, setShippingNotes] = useState('');

  async function handlePlaceBid(e: React.FormEvent) {
    e.preventDefault();
    if (!asset || !auctionItem || !walletAddr) return;
    try {
      const targetBid = solStringToLamports(bidInputSol);
      const existingRefund = userBid?.refundable ?? 0n;
      const delta = computeBidDelta(targetBid, existingRefund);

      let previousBid:
        | Parameters<typeof getPlaceBidInstructionAsync>[0]['previousBid']
        | undefined;
      if (isSome(asset.highestBidder)) {
        const [prevPda] = await findBidPda({
          asset: assetAddr,
          bidder: asset.highestBidder.value,
        });
        previousBid = prevPda;
      }

      let membership:
        | Parameters<typeof getPlaceBidInstructionAsync>[0]['membership']
        | undefined;
      if (
        auctionItem.data.visibility === Visibility.GroupGated &&
        isSome(auctionItem.data.group)
      ) {
        const [memPda] = await findMembershipPda({
          group: auctionItem.data.group.value,
          bidder: address(walletAddr),
        });
        membership = memPda;
      }

      const ix = await getPlaceBidInstructionAsync({
        bidder: client.payer,
        auction: asset.auction,
        asset: assetAddr,
        previousBid,
        membership,
        targetBid,
      });

      await previewAndSend({
        instructions: [ix],
        breakdown: {
          title: `Place Bid (${formatSol(targetBid)})`,
          subtitle:
            existingRefund > 0n
              ? `Applies ${formatSol(existingRefund)} refundable balance + ${formatSol(delta)} new SOL.`
              : 'Escrows full bid amount on-chain.',
          primaryAmountLabel:
            existingRefund > 0n ? 'Additional SOL needed (top-up delta)' : 'Escrowed bid amount',
          primaryAmountLamports: delta,
          rentDepositLamports: userBid ? 0n : 1_600_000n,
        },
        onSuccess: () => {
          void mutate();
        },
      });
    } catch (err) {
      notify({
        title: 'Invalid bid',
        description: err instanceof Error ? err.message : 'Check bid amount.',
        kind: 'error',
      });
    }
  }

  async function handleSettle() {
    if (!asset || !auctionItem) return;
    const hasWinner = isSome(asset.highestBidder);
    const winner = isSome(asset.highestBidder) ? asset.highestBidder.value : undefined;
    const winnerBid = winner
      ? (await findBidPda({ asset: assetAddr, bidder: winner }))[0]
      : undefined;

    const ix = await getSettleAssetInstructionAsync({
      caller: client.payer,
      auction: asset.auction,
      seller: auctionItem.data.seller,
      asset: assetAddr,
      winner,
      winnerBid,
    });

    await previewAndSend({
      instructions: [ix],
      breakdown: {
        title: 'Settle Asset (1-Step)',
        subtitle: hasWinner
          ? `Pays ${formatSol(asset.highestBid)} to seller and returns winner Bid rent.`
          : 'Marks expired zero-bid asset as settled.',
        primaryAmountLabel: 'SOL spent',
        primaryAmountLamports: 0n,
      },
      onSuccess: () => {
        void mutate();
      },
    });
  }

  async function handleWithdrawRefund() {
    if (!userBid) return;
    const ix = await getWithdrawRefundInstructionAsync({
      bidder: client.payer,
      asset: assetAddr,
    });
    await previewAndSend({
      instructions: [ix],
      breakdown: {
        title: 'Withdraw Outbid Refund',
        subtitle: 'Returns refundable SOL and closes your Bid PDA.',
        primaryAmountLabel: 'SOL spent',
        primaryAmountLamports: 0n,
        reclaimedNote: `Returns ${formatSol(userBid.refundable)} + Bid account rent`,
      },
      onSuccess: () => {
        void mutate();
      },
    });
  }

  async function handleUnlockFulfillment(withShipping = false) {
    if (!walletAddr) return;
    try {
      const auth = await signAuthChallenge({
        action: 'unlock-fulfillment',
        walletAddress: walletAddr,
        assetPda: assetAddr,
      });
      const res = await fetch('/api/fulfillment/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assetPda: assetAddr,
          walletAddress: walletAddr,
          nonce: auth.nonce,
          signatureBase64: auth.signatureBase64,
          shipping: withShipping
            ? {
                shippingName,
                shippingAddress,
                notes: shippingNotes || undefined,
              }
            : undefined,
        }),
      });
      const body = (await res.json()) as {
        error?: string;
        role?: 'winner' | 'seller';
        sellerContact?: string | null;
        shipping?: {
          shippingName: string;
          shippingAddress: string;
          notes: string | null;
        } | null;
      };
      if (!res.ok) {
        throw new Error(body.error ?? 'Failed to unlock fulfillment.');
      }
      setUnlockedData({
        role: body.role ?? 'winner',
        sellerContact: body.sellerContact ?? null,
        shipping: body.shipping ?? null,
      });
      notify({
        title: withShipping ? 'Shipping details saved' : 'Fulfillment unlocked',
        kind: 'success',
      });
    } catch (err) {
      notify({
        title: 'Fulfillment unlock failed',
        description: err instanceof Error ? err.message : 'Check signature.',
        kind: 'error',
      });
    }
  }

  if (assetErr) {
    return (
      <Card>
        <p className="text-sm text-rose-300">Failed to load asset account.</p>
      </Card>
    );
  }
  if (!asset) {
    return <p className="text-sm text-neutral-400">Loading asset on-chain state...</p>;
  }

  const start = Number(asset.startTime);
  const end = Number(asset.endTime);
  const isSettled = asset.status === AssetStatus.Settled;
  const isOpen = asset.status === AssetStatus.Open;
  const isLive = isOpen && nowSec >= start && nowSec < end;
  const readyToSettle = isOpen && nowSec >= end;
  const longDurationWarning = end - nowSec > 30 * 86400;

  const isSeller = walletAddr === auctionItem?.data.seller;
  const isGated = auctionItem?.data.visibility === Visibility.GroupGated;
  const needsClubJoin = isGated && !userMembership && !isSeller;
  const isTopBidder =
    walletAddr && isSome(asset.highestBidder) && asset.highestBidder.value === walletAddr;
  const isWinner =
    isSettled && walletAddr && isSome(asset.winner) && asset.winner.value === walletAddr;

  let previewDelta = 0n;
  try {
    previewDelta = computeBidDelta(
      solStringToLamports(bidInputSol || '0'),
      userBid?.refundable ?? 0n,
    );
  } catch {
    previewDelta = 0n;
  }

  return (
    <div className="space-y-6">
      {txModal}
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Left: Photos & Verified Metadata */}
        <div className="space-y-4 lg:col-span-3">
          <Card className="space-y-4">
            <div className="aspect-video overflow-hidden rounded-xl bg-neutral-950">
              {metaResult?.metadata?.photos[0] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={metaResult.metadata.photos[0]}
                  alt={metaResult.metadata.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-neutral-500">
                  {metaResult ? 'Metadata unavailable' : 'Fetching IPFS metadata...'}
                </div>
              )}
            </div>

            {metaResult?.metadata && metaResult.metadata.photos.length > 1 ? (
              <div className="grid grid-cols-4 gap-2">
                {metaResult.metadata.photos.slice(1).map((url, idx) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={idx}
                    src={url}
                    alt={`Photo ${idx + 2}`}
                    className="aspect-square rounded-lg object-cover"
                  />
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-2xl font-bold text-white">
                {metaResult?.metadata?.title ?? `Asset #${asset.assetId.toString()}`}
              </h1>
              {metaResult?.verified ? (
                <Badge tone="emerald">
                  <ShieldCheck className="h-3.5 w-3.5" /> SHA-256 Verified
                </Badge>
              ) : metaResult ? (
                <Badge tone="rose">
                  <ShieldAlert className="h-3.5 w-3.5" />{' '}
                  {metaResult.error ?? 'Unverified'}
                </Badge>
              ) : null}
            </div>

            <p className="text-sm text-neutral-300 whitespace-pre-wrap">
              {metaResult?.metadata?.description ?? asset.descriptionUri}
            </p>

            {metaResult?.metadata ? (
              <div className="grid grid-cols-3 gap-3 rounded-xl border border-neutral-800 bg-neutral-950/60 p-3 text-xs">
                <div>
                  <span className="text-neutral-400">Condition</span>
                  <p className="font-medium text-white">
                    {metaResult.metadata.condition}
                  </p>
                </div>
                <div>
                  <span className="text-neutral-400">Category</span>
                  <p className="font-medium text-white">
                    {metaResult.metadata.category}
                  </p>
                </div>
                <div>
                  <span className="text-neutral-400">Ships to</span>
                  <p className="font-medium text-white">
                    {metaResult.metadata.shippingRegion}
                  </p>
                </div>
              </div>
            ) : null}
          </Card>
        </div>

        {/* Right: Bidding, Countdown, Settlement */}
        <div className="space-y-4 lg:col-span-2">
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <Badge tone={isSettled ? 'neutral' : isLive ? 'emerald' : 'amber'}>
                {isSettled
                  ? 'Settled'
                  : readyToSettle
                    ? 'Ended — Ready to Settle'
                    : isLive
                      ? 'Live Bidding'
                      : 'Upcoming'}
              </Badge>
              <span className="flex items-center gap-1 text-xs text-neutral-300">
                <Clock className="h-3.5 w-3.5 text-neutral-200" />
                {nowSec < start
                  ? `Starts in ${formatCountdown(start - nowSec)}`
                  : formatCountdown(end - nowSec)}
              </span>
            </div>

            {longDurationWarning ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  Uncapped duration notice: this auction ends on{' '}
                  {new Date(end * 1000).toLocaleDateString()}. Top bids remain
                  locked until settlement unless outbid.
                </span>
              </div>
            ) : null}

            <div className="space-y-2 rounded-xl border border-neutral-800 bg-neutral-950/70 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-neutral-400">
                  {isSome(asset.highestBidder) ? 'Current Highest Bid' : 'Starting Price'}
                </span>
                <span className="text-lg font-bold text-neutral-100">
                  {formatSol(
                    isSome(asset.highestBidder)
                      ? asset.highestBid
                      : asset.startingPrice,
                  )}
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-neutral-400">Minimum Increment</span>
                <span className="text-neutral-200">{formatSol(asset.minIncrement)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-neutral-400">Leading Bidder</span>
                <span className="text-neutral-200">
                  {isSome(asset.highestBidder)
                    ? shortenAddress(asset.highestBidder.value)
                    : 'None yet'}
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-neutral-400">Seller</span>
                <span className="text-neutral-200">
                  {auctionItem ? shortenAddress(auctionItem.data.seller) : '...'}
                </span>
              </div>
            </div>

            {needsClubJoin && auctionItem && isSome(auctionItem.data.group) ? (
              <div className="space-y-2 rounded-xl border border-neutral-700 bg-neutral-800/60 p-3 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-neutral-100">
                  <Lock className="h-3.5 w-3.5" /> Club Membership Required
                </p>
                <p className="text-neutral-300">
                  Deposit the club&apos;s refundable entry SOL to bid in this
                  auction.
                </p>
                <Link href={`/groups/${auctionItem.data.group.value}`}>
                  <Button variant="secondary" size="sm" className="w-full">
                    Go to Club & Join
                  </Button>
                </Link>
              </div>
            ) : null}

            {userBid && userBid.refundable > 0n ? (
              <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                <p className="text-amber-200">
                  You have{' '}
                  <span className="font-semibold">
                    {formatSol(userBid.refundable)}
                  </span>{' '}
                  refundable on this asset. Rebid to apply it via top-up delta,
                  or withdraw it now:
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={handleWithdrawRefund}
                  className="w-full"
                >
                  Withdraw {formatSol(userBid.refundable)} + Rent
                </Button>
              </div>
            ) : null}

            {isLive && !isSeller && !needsClubJoin ? (
              <form onSubmit={handlePlaceBid} className="space-y-3">
                <div>
                  <Label>
                    Target Bid (SOL · min {formatSol(minNextLamports)})
                  </Label>
                  <Input
                    value={bidInputSol}
                    onChange={(e) => setBidInputSol(e.target.value)}
                    disabled={Boolean(isTopBidder)}
                    required
                  />
                  {userBid && userBid.refundable > 0n ? (
                    <p className="mt-1 text-xs text-neutral-100">
                      Top-up delta: only {formatSol(previewDelta)} leaves your
                      wallet!
                    </p>
                  ) : null}
                </div>
                <Button
                  type="submit"
                  disabled={isBusy || Boolean(isTopBidder) || !walletAddr}
                  className="w-full"
                >
                  {isTopBidder
                    ? 'You Hold the Highest Bid'
                    : nowSec >= end - 10
                      ? 'Closing Soon — Place Bid'
                      : 'Preview & Place Bid'}
                </Button>
              </form>
            ) : null}

            {readyToSettle ? (
              <Button
                variant="secondary"
                disabled={isBusy || !walletAddr}
                onClick={handleSettle}
                className="w-full"
              >
                Settle Auction (1-Step)
              </Button>
            ) : null}
          </Card>

          {/* Post-Win Fulfillment Card (O3.3) */}
          {isSettled && (isWinner || isSeller) ? (
            <Card className="space-y-3 border-neutral-700">
              <div className="flex items-center gap-2 text-neutral-100">
                <PackageCheck className="h-5 w-5" />
                <h2 className="font-semibold text-white">
                  Physical Fulfillment Handoff
                </h2>
              </div>
              <p className="text-xs text-neutral-400">
                Sign a free message (0 SOL) to verify your wallet against the
                settled on-chain winner/seller and unlock private shipping info.
              </p>

              {!unlockedData ? (
                <Button
                  size="sm"
                  disabled={isSigning}
                  onClick={() => handleUnlockFulfillment(false)}
                  className="w-full"
                >
                  {isSigning
                    ? 'Sign Message in Wallet...'
                    : 'Unlock Private Fulfillment Info'}
                </Button>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
                    <span className="text-neutral-400">Seller Contact:</span>
                    <p className="mt-0.5 font-medium text-white">
                      {unlockedData.sellerContact ?? 'Not provided by seller'}
                    </p>
                  </div>

                  {unlockedData.shipping ? (
                    <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3 space-y-1">
                      <span className="text-neutral-400">Winner Shipping:</span>
                      <p className="font-medium text-white">
                        {unlockedData.shipping.shippingName}
                      </p>
                      <p className="text-neutral-300">
                        {unlockedData.shipping.shippingAddress}
                      </p>
                      {unlockedData.shipping.notes ? (
                        <p className="text-neutral-400">
                          Notes: {unlockedData.shipping.notes}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {isWinner ? (
                    <div className="space-y-2 border-t border-neutral-800 pt-2">
                      <Label>Submit / Update Shipping Details</Label>
                      <Input
                        placeholder="Recipient full name"
                        value={shippingName}
                        onChange={(e) => setShippingName(e.target.value)}
                      />
                      <Textarea
                        rows={2}
                        placeholder="Full shipping address"
                        value={shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                      />
                      <Input
                        placeholder="Delivery notes (optional)"
                        value={shippingNotes}
                        onChange={(e) => setShippingNotes(e.target.value)}
                      />
                      <Button
                        size="sm"
                        disabled={isSigning || !shippingName || !shippingAddress}
                        onClick={() => handleUnlockFulfillment(true)}
                        className="w-full"
                      >
                        Save Shipping Details (Sign Free Proof)
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
