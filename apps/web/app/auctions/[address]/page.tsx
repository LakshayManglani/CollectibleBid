'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { address, isSome } from '@solana/kit';
import { useClient } from '@solana/react';
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react';
import { AssetStatus, Visibility } from '@auction/sdk';
import {
  ArrowLeft,
  Gavel,
  Globe,
  Lock,
  Package,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type { AppClient } from '@/app/providers';
import { AssetCard } from '@/components/AssetCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAssetMetadataMap } from '@/hooks/useAssetMetadata';
import { useChainClockOffset, useProgramData } from '@/hooks/useProgramData';
import { formatSol, shortenAddress } from '@/lib/solana';

type ItemFilter = 'all' | 'live' | 'upcoming' | 'ready' | 'settled';

export default function AuctionDetailPage() {
  const params = useParams<{ address: string }>();
  const auctionAddr = address(params.address);
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const { data, isLoading } = useProgramData();
  const clockOffset = useChainClockOffset();

  const [statusFilter, setStatusFilter] = useState<ItemFilter>('all');
  const [search, setSearch] = useState('');

  const nowSec = Math.floor(Date.now() / 1000) + clockOffset;

  const auctionItem = useMemo(
    () => (data?.auctions ?? []).find((a) => a.address === auctionAddr) ?? null,
    [data, auctionAddr],
  );

  const linkedGroup = useMemo(() => {
    if (!auctionItem || !isSome(auctionItem.data.group)) return null;
    const gAddr = auctionItem.data.group.value;
    return (data?.groups ?? []).find((g) => g.address === gAddr) ?? null;
  }, [data, auctionItem]);

  const auctionAssets = useMemo(
    () => (data?.assets ?? []).filter((a) => a.data.auction === auctionAddr),
    [data, auctionAddr],
  );

  const metaMap = useAssetMetadataMap(auctionAssets);

  const stats = useMemo(() => {
    let live = 0;
    let upcoming = 0;
    let ready = 0;
    let settled = 0;
    let bidVolume = 0n;
    for (const item of auctionAssets) {
      const start = Number(item.data.startTime);
      const end = Number(item.data.endTime);
      if (item.data.status === AssetStatus.Settled) {
        settled += 1;
      } else if (nowSec < start) {
        upcoming += 1;
      } else if (nowSec >= end) {
        ready += 1;
      } else {
        live += 1;
      }
      if (isSome(item.data.highestBidder)) {
        bidVolume += item.data.highestBid;
      }
    }
    return { live, upcoming, ready, settled, bidVolume };
  }, [auctionAssets, nowSec]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auctionAssets.filter((item) => {
      const start = Number(item.data.startTime);
      const end = Number(item.data.endTime);
      const isSettled = item.data.status === AssetStatus.Settled;
      if (statusFilter === 'settled' && !isSettled) return false;
      if (statusFilter === 'upcoming' && (isSettled || nowSec >= start)) {
        return false;
      }
      if (
        statusFilter === 'live' &&
        (isSettled || nowSec < start || nowSec >= end)
      ) {
        return false;
      }
      if (statusFilter === 'ready' && (isSettled || nowSec < end)) {
        return false;
      }
      if (q) {
        const meta = metaMap[item.address]?.metadata;
        const text = [
          meta?.title,
          meta?.category,
          meta?.condition,
          `asset #${item.data.assetId.toString()}`,
          item.address,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [auctionAssets, statusFilter, search, nowSec, metaMap]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-36 w-full rounded-xl" />
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-72 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (!auctionItem) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Gavel />
          </EmptyMedia>
          <EmptyTitle>Auction not found on-chain</EmptyTitle>
          <EmptyDescription>
            Check the auction address or return to Explore to browse active auctions.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="outline">
            <Link href="/">Back to Explore</Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  const isGated = auctionItem.data.visibility === Visibility.GroupGated;
  const isSeller = connected?.account.address === auctionItem.data.seller;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href="/">
            <ArrowLeft className="h-4 w-4" />
            Back to Explore
          </Link>
        </Button>
        {isSeller ? (
          <Button asChild size="sm">
            <Link href="/studio">
              <Plus className="h-4 w-4" />
              Manage in Studio
            </Link>
          </Button>
        ) : null}
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={isGated ? 'secondary' : 'outline'}>
                {isGated ? (
                  <>
                    <Lock className="h-3 w-3" /> Club-Gated Auction
                  </>
                ) : (
                  <>
                    <Globe className="h-3 w-3" /> Public Auction
                  </>
                )}
              </Badge>
              <Badge variant="outline">
                {auctionAssets.length}{' '}
                {auctionAssets.length === 1 ? 'collectible' : 'collectibles'}
              </Badge>
              {stats.live > 0 ? (
                <Badge>{stats.live} live now</Badge>
              ) : null}
            </div>
            <CardTitle className="text-2xl font-bold">
              Auction #{auctionItem.data.auctionId.toString()}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Seller: {shortenAddress(auctionItem.data.seller, 6)} · Address:{' '}
              {shortenAddress(auctionAddr, 6)}
            </p>
          </div>

          {linkedGroup ? (
            <Button asChild variant="outline" size="sm">
              <Link href={`/groups/${linkedGroup.address}`}>
                <Lock className="h-3.5 w-3.5" />
                Club #{linkedGroup.data.groupId.toString()} (
                {formatSol(linkedGroup.data.entryDeposit)} deposit)
              </Link>
            </Button>
          ) : null}
        </CardHeader>

        <CardContent>
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-background/60 p-4 text-xs sm:grid-cols-5">
            <div>
              <p className="text-muted-foreground">Total Items</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {auctionAssets.length}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Live Bidding</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {stats.live}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Upcoming</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {stats.upcoming}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Ready / Settled</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {stats.ready + stats.settled}
              </p>
            </div>
            <div>
              <p className="text-muted-foreground">Active Bid Volume</p>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {formatSol(stats.bidVolume)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card/50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All Items'],
              ['live', 'Live'],
              ['upcoming', 'Upcoming'],
              ['ready', 'Ready to Settle'],
              ['settled', 'Settled'],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={statusFilter === key ? 'default' : 'outline'}
              onClick={() => setStatusFilter(key)}
            >
              {label}
            </Button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search items in this auction..."
            className="pl-9 pr-8"
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {filteredAssets.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Package />
            </EmptyMedia>
            <EmptyTitle>No collectibles found in this auction</EmptyTitle>
            <EmptyDescription>
              {auctionAssets.length === 0
                ? 'The seller has not listed any physical collectibles in this auction yet.'
                : 'No collectibles match your active filter or search query.'}
            </EmptyDescription>
          </EmptyHeader>
          {isSeller && auctionAssets.length === 0 ? (
            <EmptyContent>
              <Button asChild>
                <Link href="/studio">Add Collectible in Studio</Link>
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredAssets.map((item) => (
            <AssetCard
              key={item.address}
              assetAddress={item.address}
              asset={item.data}
              auction={auctionItem.data}
              nowSec={nowSec}
            />
          ))}
        </div>
      )}
    </div>
  );
}
