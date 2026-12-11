'use client';

import React, { useMemo } from 'react';
import { useParams } from 'next/navigation';
import { address, isSome } from '@solana/kit';
import { useClient } from '@solana/react';
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react';
import {
  getJoinGroupInstructionAsync,
  getLeaveGroupInstructionAsync,
} from '@auction/sdk';
import { Lock, Users } from 'lucide-react';
import type { AppClient } from '@/app/providers';
import { AssetCard } from '@/components/AssetCard';
import { Badge, Button, Card } from '@/components/ui/primitives';
import { useAuctionTx } from '@/hooks/useAuctionTx';
import { useChainClockOffset, useProgramData } from '@/hooks/useProgramData';
import { formatSol, shortenAddress } from '@/lib/solana';

export default function GroupDetailPage() {
  const params = useParams<{ address: string }>();
  const groupAddr = address(params.address);
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const { data, isLoading, mutate } = useProgramData();
  const clockOffset = useChainClockOffset();
  const { previewAndSend, txModal, isBusy } = useAuctionTx();

  const nowSec = Math.floor(Date.now() / 1000) + clockOffset;

  const groupItem = useMemo(
    () => data?.groups.find((g) => g.address === groupAddr) ?? null,
    [data, groupAddr],
  );

  const members = useMemo(
    () => (data?.memberships ?? []).filter((m) => m.data.group === groupAddr),
    [data, groupAddr],
  );

  const userMembership = useMemo(() => {
    const walletAddr = connected?.account.address;
    if (!walletAddr) return null;
    return members.find((m) => m.data.bidder === walletAddr) ?? null;
  }, [members, connected]);

  const groupAuctions = useMemo(
    () =>
      (data?.auctions ?? []).filter(
        (a) => isSome(a.data.group) && a.data.group.value === groupAddr,
      ),
    [data, groupAddr],
  );

  const groupAssets = useMemo(() => {
    const auctionIds = new Set(groupAuctions.map((a) => a.address));
    const auctionMap = new Map(groupAuctions.map((a) => [a.address, a.data]));
    return (data?.assets ?? [])
      .filter((item) => auctionIds.has(item.data.auction))
      .map((item) => ({ ...item, auction: auctionMap.get(item.data.auction) }));
  }, [data, groupAuctions]);

  async function handleJoin() {
    if (!groupItem) return;
    const ix = await getJoinGroupInstructionAsync({
      bidder: client.payer,
      group: groupAddr,
    });
    await previewAndSend({
      instructions: [ix],
      breakdown: {
        title: `Join Club #${groupItem.data.groupId.toString()}`,
        subtitle: 'Entry deposit is locked in your Membership PDA and fully refundable when you leave.',
        primaryAmountLabel: 'Refundable entry deposit',
        primaryAmountLamports: groupItem.data.entryDeposit,
        rentDepositLamports: 1_500_000n,
      },
      onSuccess: () => {
        void mutate();
      },
    });
  }

  async function handleLeave() {
    if (!groupItem) return;
    const ix = await getLeaveGroupInstructionAsync({
      bidder: client.payer,
      group: groupAddr,
    });
    await previewAndSend({
      instructions: [ix],
      breakdown: {
        title: `Leave Club #${groupItem.data.groupId.toString()}`,
        subtitle: 'Closes your Membership PDA and returns both your entry deposit and account rent.',
        primaryAmountLabel: 'SOL added to wallet',
        primaryAmountLamports: 0n,
        reclaimedNote: `Returns ${formatSol(groupItem.data.entryDeposit)} deposit + Membership rent`,
      },
      onSuccess: () => {
        void mutate();
      },
    });
  }

  if (isLoading) {
    return <p className="text-sm text-neutral-400">Loading collector club...</p>;
  }

  if (!groupItem) {
    return (
      <Card>
        <p className="text-sm text-neutral-300">Collector club not found on-chain.</p>
      </Card>
    );
  }

  const isSeller = connected?.account.address === groupItem.data.seller;

  return (
    <div className="space-y-6">
      {txModal}
      <Card className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Badge tone="violet">
              <Lock className="h-3 w-3" /> Deposit-Gated Club
            </Badge>
            <Badge tone="neutral">
              <Users className="h-3 w-3" /> {members.length} members
            </Badge>
          </div>
          <h1 className="text-2xl font-bold text-white">
            Collector Club #{groupItem.data.groupId.toString()}
          </h1>
          <p className="text-xs text-neutral-400">
            Owner: {shortenAddress(groupItem.data.seller)} · Club Address:{' '}
            {shortenAddress(groupAddr)}
          </p>
        </div>

        <div className="flex flex-col items-start gap-3 md:items-end">
          <div className="text-sm">
            <span className="text-neutral-400">Entry Deposit: </span>
            <span className="font-semibold text-neutral-100">
              {formatSol(groupItem.data.entryDeposit)}
            </span>
          </div>
          {isSeller ? (
            <Badge tone="amber">You own this club</Badge>
          ) : userMembership ? (
            <Button variant="outline" disabled={isBusy} onClick={handleLeave}>
              Leave Club & Reclaim {formatSol(userMembership.data.deposit)}
            </Button>
          ) : (
            <Button disabled={isBusy} onClick={handleJoin}>
              Join Club ({formatSol(groupItem.data.entryDeposit)} Deposit)
            </Button>
          )}
        </div>
      </Card>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-white">
          Club Auctions ({groupAssets.length} assets)
        </h2>
        {groupAssets.length === 0 ? (
          <Card>
            <p className="text-sm text-neutral-400">
              No assets listed under this collector club yet.
            </p>
          </Card>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {groupAssets.map((item) => (
              <AssetCard
                key={item.address}
                assetAddress={item.address}
                asset={item.data}
                auction={item.auction}
                nowSec={nowSec}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
