'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { isSome } from '@solana/kit';
import { useClient } from '@solana/react';
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react';
import {
  AssetStatus,
  getLeaveGroupInstructionAsync,
  getWithdrawRefundInstructionAsync,
} from '@auction/sdk';
import { Image as ImageIcon } from 'lucide-react';
import type { AppClient } from '@/app/providers';
import { useToast } from '@/components/ToastProvider';
import { Badge, Button, Card, Input } from '@/components/ui/primitives';
import { useAssetMetadataMap } from '@/hooks/useAssetMetadata';
import { useAuctionTx } from '@/hooks/useAuctionTx';
import { useProgramData } from '@/hooks/useProgramData';
import { useWalletAuth } from '@/hooks/useWalletAuth';
import { formatSol, shortenAddress } from '@/lib/solana';

export default function MyBidsPage() {
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const { notify } = useToast();
  const { data, isLoading, mutate } = useProgramData();
  const { previewAndSend, txModal, isBusy } = useAuctionTx();
  const { signAuthChallenge, isSigning } = useWalletAuth();

  const walletAddr = connected?.account.address;
  const [displayName, setDisplayName] = useState('');

  useEffect(() => {
    if (!walletAddr) return;
    let active = true;
    fetch(`/api/profile?wallet=${encodeURIComponent(walletAddr)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { profile?: { displayName?: string } | null } | null) => {
        if (active && body?.profile?.displayName) {
          setDisplayName(body.profile.displayName);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [walletAddr]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!walletAddr || !displayName.trim()) return;
    try {
      const auth = await signAuthChallenge({
        action: 'update-profile',
        walletAddress: walletAddr,
      });
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletAddress: walletAddr,
          displayName: displayName.trim(),
          nonce: auth.nonce,
          signatureBase64: auth.signatureBase64,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? 'Failed to save profile.');
      }
      notify({ title: 'Collector profile saved', kind: 'success' });
    } catch (err) {
      notify({
        title: 'Profile update failed',
        description: err instanceof Error ? err.message : 'Check database/signature.',
        kind: 'error',
      });
    }
  }

  const assetMap = useMemo(() => {
    const map = new Map<string, NonNullable<typeof data>['assets'][number]>();
    for (const a of data?.assets ?? []) {
      map.set(a.address, a);
    }
    return map;
  }, [data]);

  const myBids = useMemo(() => {
    if (!walletAddr) return [];
    return (data?.bids ?? []).filter((b) => b.data.bidder === walletAddr);
  }, [data, walletAddr]);

  const myMemberships = useMemo(() => {
    if (!walletAddr) return [];
    return (data?.memberships ?? []).filter((m) => m.data.bidder === walletAddr);
  }, [data, walletAddr]);

  const wonAssets = useMemo(() => {
    if (!walletAddr) return [];
    return (data?.assets ?? []).filter(
      (a) =>
        a.data.status === AssetStatus.Settled &&
        isSome(a.data.winner) &&
        a.data.winner.value === walletAddr,
    );
  }, [data, walletAddr]);

  const relevantAssets = useMemo(() => {
    const seen = new Map<string, NonNullable<typeof data>['assets'][number]>();
    for (const b of myBids) {
      const found = assetMap.get(b.data.asset);
      if (found) seen.set(found.address, found);
    }
    for (const w of wonAssets) {
      seen.set(w.address, w);
    }
    return Array.from(seen.values());
  }, [myBids, wonAssets, assetMap]);

  const metaMap = useAssetMetadataMap(relevantAssets);

  const totalLockedBids = useMemo(
    () => myBids.reduce((acc, b) => acc + b.data.locked, 0n),
    [myBids],
  );
  const totalRefundable = useMemo(
    () => myBids.reduce((acc, b) => acc + b.data.refundable, 0n),
    [myBids],
  );
  const totalClubDeposits = useMemo(
    () => myMemberships.reduce((acc, m) => acc + m.data.deposit, 0n),
    [myMemberships],
  );

  async function handleWithdrawRefund(assetAddr: string, refundLamports: bigint) {
    const ix = await getWithdrawRefundInstructionAsync({
      bidder: client.payer,
      asset: assetAddr as Parameters<typeof getWithdrawRefundInstructionAsync>[0]['asset'],
    });
    await previewAndSend({
      instructions: [ix],
      breakdown: {
        title: 'Withdraw Outbid Refund',
        subtitle: 'Transfers your refundable SOL from the vault and closes your Bid PDA.',
        primaryAmountLabel: 'SOL spent',
        primaryAmountLamports: 0n,
        reclaimedNote: `Returns ${formatSol(refundLamports)} + Bid account rent`,
      },
      onSuccess: () => {
        void mutate();
      },
    });
  }

  async function handleLeaveClub(groupAddr: string, depositLamports: bigint) {
    const ix = await getLeaveGroupInstructionAsync({
      bidder: client.payer,
      group: groupAddr as Parameters<typeof getLeaveGroupInstructionAsync>[0]['group'],
    });
    await previewAndSend({
      instructions: [ix],
      breakdown: {
        title: 'Withdraw Club Entry Deposit',
        subtitle: 'Leaves the club and returns your deposit + Membership rent.',
        primaryAmountLabel: 'SOL spent',
        primaryAmountLamports: 0n,
        reclaimedNote: `Returns ${formatSol(depositLamports)} + Membership rent`,
      },
      onSuccess: () => {
        void mutate();
      },
    });
  }

  if (!walletAddr) {
    return (
      <Card>
        <p className="text-sm text-neutral-300">
          Connect your wallet to view active bids, outbid refunds, won items, and
          club deposits.
        </p>
      </Card>
    );
  }

  if (isLoading) {
    return <p className="text-sm text-neutral-400">Loading your bids...</p>;
  }

  return (
    <div className="space-y-8">
      {txModal}
      <div>
        <h1 className="text-2xl font-bold text-white">My Bids &amp; Refunds</h1>
        <p className="mt-1 text-sm text-neutral-400">
          Claim outbid refunds immediately (or reuse them via top-up delta
          bidding on the asset page).
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-neutral-400">Leading Escrowed Bids</p>
          <p className="mt-1 text-xl font-bold text-white">{formatSol(totalLockedBids)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-neutral-400">Outbid Refundable</p>
          <p className="mt-1 text-xl font-bold text-amber-300">{formatSol(totalRefundable)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-neutral-400">Club Entry Deposits</p>
          <p className="mt-1 text-xl font-bold text-white">{formatSol(totalClubDeposits)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-neutral-400">Settled Wins</p>
          <p className="mt-1 text-xl font-bold text-white">{wonAssets.length}</p>
        </Card>
      </div>

      <Card>
        <form
          onSubmit={handleSaveProfile}
          className="flex flex-col gap-3 sm:flex-row sm:items-center"
        >
          <div className="flex-1">
            <Input
              placeholder="Optional collector display name (stored in Postgres)"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              minLength={2}
              maxLength={40}
            />
          </div>
          <Button type="submit" variant="outline" size="sm" disabled={isSigning}>
            {isSigning ? 'Signing...' : 'Save Display Name'}
          </Button>
        </form>
      </Card>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">
          Active & Refundable Bids ({myBids.length})
        </h2>
        {myBids.length === 0 ? (
          <Card>
            <p className="text-sm text-neutral-400">No open bid records found.</p>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {myBids.map((b) => {
              const assetEntry = assetMap.get(b.data.asset);
              const meta = metaMap[b.data.asset]?.metadata;
              const thumb = meta?.photos[0];
              const isLeading = b.data.locked > 0n;
              const hasRefund = b.data.refundable > 0n;
              return (
                <Card key={b.address} className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumb}
                          alt={meta?.title ?? 'Asset'}
                          className="h-11 w-11 shrink-0 rounded-lg border border-neutral-800 object-cover"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-neutral-800 bg-neutral-950 text-neutral-500">
                          <ImageIcon className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <Link
                          href={`/assets/${b.data.asset}`}
                          className="block truncate font-semibold text-white hover:text-neutral-200"
                        >
                          {meta?.title ??
                            `Asset #${assetEntry?.data.assetId.toString() ?? shortenAddress(b.data.asset)}`}
                        </Link>
                        <p className="text-xs text-neutral-400">
                          Asset #{assetEntry?.data.assetId.toString() ?? '?'} ·{' '}
                          {shortenAddress(b.data.asset)}
                        </p>
                      </div>
                    </div>
                    <Badge tone={isLeading ? 'emerald' : 'amber'}>
                      {isLeading ? 'Leading Bid' : 'Outbid (Refundable)'}
                    </Badge>
                  </div>
                  <div className="space-y-1 text-xs text-neutral-300">
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Locked bid</span>
                      <span>{formatSol(b.data.locked)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-neutral-400">Refundable balance</span>
                      <span className="font-semibold text-amber-300">
                        {formatSol(b.data.refundable)}
                      </span>
                    </div>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <Link href={`/assets/${b.data.asset}`} className="flex-1">
                      <Button variant="outline" size="sm" className="w-full">
                        View Asset
                      </Button>
                    </Link>
                    {hasRefund ? (
                      <Button
                        size="sm"
                        className="flex-1"
                        disabled={isBusy}
                        onClick={() =>
                          handleWithdrawRefund(b.data.asset, b.data.refundable)
                        }
                      >
                        Withdraw {formatSol(b.data.refundable)}
                      </Button>
                    ) : null}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">
          Won Collectibles ({wonAssets.length})
        </h2>
        {wonAssets.length === 0 ? (
          <Card>
            <p className="text-sm text-neutral-400">No settled wins yet.</p>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {wonAssets.map((a) => {
              const meta = metaMap[a.address]?.metadata;
              const thumb = meta?.photos[0];
              return (
                <Card key={a.address} className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumb}
                        alt={meta?.title ?? 'Won Asset'}
                        className="h-11 w-11 shrink-0 rounded-lg border border-neutral-800 object-cover"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-neutral-800 bg-neutral-950 text-neutral-500">
                        <ImageIcon className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">
                        {meta?.title ?? `Asset #${a.data.assetId.toString()}`}
                      </p>
                      <p className="text-xs text-neutral-300">
                        Winning bid: {formatSol(a.data.highestBid)}
                      </p>
                    </div>
                  </div>
                  <Link href={`/assets/${a.address}`}>
                    <Button size="sm">Unlock Shipping Contact</Button>
                  </Link>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-white">
          Club Entry Deposits ({myMemberships.length})
        </h2>
        {myMemberships.length === 0 ? (
          <Card>
            <p className="text-sm text-neutral-400">No active club deposits.</p>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {myMemberships.map((m) => (
              <Card key={m.address} className="flex items-center justify-between">
                <div>
                  <Link
                    href={`/groups/${m.data.group}`}
                    className="font-semibold text-white hover:text-neutral-200"
                  >
                    Club {shortenAddress(m.data.group)}
                  </Link>
                  <p className="text-xs text-neutral-400">
                    Locked deposit: {formatSol(m.data.deposit)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => handleLeaveClub(m.data.group, m.data.deposit)}
                >
                  Leave & Reclaim
                </Button>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
