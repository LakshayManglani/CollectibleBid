'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { isSome } from '@solana/kit';
import { AssetStatus, Visibility } from '@auction/sdk';
import {
  ArrowRight,
  Gavel,
  Globe,
  Image as ImageIcon,
  Lock,
  Package,
  Plus,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { AssetCard } from '@/components/AssetCard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAssetMetadataMap } from '@/hooks/useAssetMetadata';
import { useChainClockOffset, useProgramData } from '@/hooks/useProgramData';
import { formatSol, shortenAddress } from '@/lib/solana';

type TabKey = 'auctions' | 'collectibles' | 'clubs';
type VisibilityFilter = 'all' | 'public' | 'gated';
type AuctionStatusFilter = 'all' | 'running' | 'upcoming' | 'settled';
type AssetStatusFilter = 'all' | 'live' | 'upcoming' | 'ready' | 'settled';

const exploreChartConfig = {
  items: {
    label: 'Collectibles',
    color: 'var(--chart-1)',
  },
  poolSol: {
    label: 'Pool SOL',
    color: 'var(--chart-3)',
  },
} satisfies ChartConfig;

export default function ExplorePage() {
  const { data, isLoading, error, mutate } = useProgramData();
  const clockOffset = useChainClockOffset();
  const [tab, setTab] = useState<TabKey>('auctions');
  const [visibilityFilter, setVisibilityFilter] =
    useState<VisibilityFilter>('all');
  const [auctionStatusFilter, setAuctionStatusFilter] =
    useState<AuctionStatusFilter>('all');
  const [assetStatusFilter, setAssetStatusFilter] =
    useState<AssetStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const nowSec = Math.floor(Date.now() / 1000) + clockOffset;
  const metaMap = useAssetMetadataMap(data?.assets ?? []);

  const groupByAddress = useMemo(() => {
    const map = new Map<
      string,
      NonNullable<typeof data>['groups'][number]['data']
    >();
    for (const g of data?.groups ?? []) {
      map.set(g.address, g.data);
    }
    return map;
  }, [data]);

  const auctionByAddress = useMemo(() => {
    const map = new Map<
      string,
      NonNullable<typeof data>['auctions'][number]['data']
    >();
    for (const a of data?.auctions ?? []) {
      map.set(a.address, a.data);
    }
    return map;
  }, [data]);

  const memberCountByGroup = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of data?.memberships ?? []) {
      counts.set(m.data.group, (counts.get(m.data.group) ?? 0) + 1);
    }
    return counts;
  }, [data]);

  const auctionCountByGroup = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of data?.auctions ?? []) {
      if (isSome(a.data.group)) {
        counts.set(a.data.group.value, (counts.get(a.data.group.value) ?? 0) + 1);
      }
    }
    return counts;
  }, [data]);

  const auctionSummaries = useMemo(() => {
    const byAuction = new Map<
      string,
      NonNullable<typeof data>['assets']
    >();
    for (const asset of data?.assets ?? []) {
      const list = byAuction.get(asset.data.auction) ?? [];
      list.push(asset);
      byAuction.set(asset.data.auction, list);
    }

    return (data?.auctions ?? []).map((auction) => {
      const items = byAuction.get(auction.address) ?? [];
      let live = 0;
      let upcoming = 0;
      let ready = 0;
      let settled = 0;
      let poolLamports = 0n;

      for (const item of items) {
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
        poolLamports += isSome(item.data.highestBidder)
          ? item.data.highestBid
          : item.data.startingPrice;
      }

      const linkedGroup = isSome(auction.data.group)
        ? groupByAddress.get(auction.data.group.value) ?? null
        : null;

      const isRunning = live > 0 || ready > 0;
      return {
        auction,
        items,
        live,
        upcoming,
        ready,
        settled,
        isRunning,
        poolLamports,
        linkedGroup,
      };
    });
  }, [data, nowSec, groupByAddress]);

  const platformMetrics = useMemo(() => {
    let runningAuctions = 0;
    let liveCollectibles = 0;
    let totalEscrowed = 0n;
    for (const s of auctionSummaries) {
      if (s.live > 0 || s.upcoming > 0) runningAuctions += 1;
      liveCollectibles += s.live;
    }
    for (const a of data?.assets ?? []) {
      if (isSome(a.data.highestBidder)) {
        totalEscrowed += a.data.highestBid;
      }
    }
    return {
      runningAuctions,
      totalAuctions: data?.auctions.length ?? 0,
      liveCollectibles,
      totalCollectibles: data?.assets.length ?? 0,
      totalEscrowed,
      totalClubs: data?.groups.length ?? 0,
    };
  }, [auctionSummaries, data]);

  const chartData = useMemo(() => {
    return auctionSummaries.slice(0, 6).map((s) => ({
      name: `#${s.auction.data.auctionId.toString()}`,
      items: s.items.length,
      poolSol: Number((Number(s.poolLamports) / 1_000_000_000).toFixed(2)),
    }));
  }, [auctionSummaries]);

  const filteredAuctions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auctionSummaries.filter((s) => {
      const isGated = s.auction.data.visibility === Visibility.GroupGated;
      if (visibilityFilter === 'public' && isGated) return false;
      if (visibilityFilter === 'gated' && !isGated) return false;

      if (auctionStatusFilter === 'running' && !s.isRunning) return false;
      if (auctionStatusFilter === 'upcoming' && s.upcoming === 0) return false;
      if (
        auctionStatusFilter === 'settled' &&
        !(s.items.length > 0 && s.settled === s.items.length)
      ) {
        return false;
      }

      if (q) {
        const itemTitles = s.items
          .map((item) => metaMap[item.address]?.metadata?.title ?? '')
          .join(' ');
        const haystack = [
          `auction #${s.auction.data.auctionId.toString()}`,
          s.auction.address,
          s.auction.data.seller,
          s.linkedGroup ? `club #${s.linkedGroup.groupId.toString()}` : '',
          itemTitles,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    auctionSummaries,
    visibilityFilter,
    auctionStatusFilter,
    searchQuery,
    metaMap,
  ]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (data?.assets ?? []).filter((item) => {
      const auction = auctionByAddress.get(item.data.auction);
      const isGated = auction?.visibility === Visibility.GroupGated;
      if (visibilityFilter === 'public' && isGated) return false;
      if (visibilityFilter === 'gated' && !isGated) return false;

      const start = Number(item.data.startTime);
      const end = Number(item.data.endTime);
      const isSettled = item.data.status === AssetStatus.Settled;
      if (assetStatusFilter === 'settled' && !isSettled) return false;
      if (assetStatusFilter === 'upcoming' && (isSettled || nowSec >= start)) {
        return false;
      }
      if (
        assetStatusFilter === 'live' &&
        (isSettled || nowSec < start || nowSec >= end)
      ) {
        return false;
      }
      if (assetStatusFilter === 'ready' && (isSettled || nowSec < end)) {
        return false;
      }

      if (q) {
        const meta = metaMap[item.address]?.metadata;
        const haystack = [
          meta?.title,
          meta?.category,
          meta?.condition,
          `asset #${item.data.assetId.toString()}`,
          item.address,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    data,
    auctionByAddress,
    visibilityFilter,
    assetStatusFilter,
    searchQuery,
    nowSec,
    metaMap,
  ]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = data?.groups ?? [];
    if (!q) return list;
    return list.filter((g) =>
      `club #${g.data.groupId.toString()} ${g.address} ${g.data.seller}`
        .toLowerCase()
        .includes(q),
    );
  }, [data, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Hero + Marketplace Chart */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <Badge variant="outline">Solana Physical Collectibles Escrow</Badge>
              <CardTitle className="text-2xl font-bold tracking-tight sm:text-3xl">
                Collector Auctions &amp; Deposit Clubs
              </CardTitle>
              <CardDescription className="max-w-xl">
                Browse active auctions, open an auction to inspect every verified
                physical collectible inside, bid in SOL escrow, or join
                deposit-gated clubs.
              </CardDescription>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button asChild size="sm">
                <Link href="/studio">
                  <Plus className="h-4 w-4" />
                  Seller Studio
                </Link>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void mutate()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </Button>
            </div>
          </CardHeader>

          <CardContent>
            <div className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-4">
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-xs text-muted-foreground">Running Auctions</p>
                <p className="mt-1 text-xl font-bold text-foreground">
                  {platformMetrics.runningAuctions}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">
                    / {platformMetrics.totalAuctions}
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-xs text-muted-foreground">Live Collectibles</p>
                <p className="mt-1 text-xl font-bold text-foreground">
                  {platformMetrics.liveCollectibles}
                  <span className="ml-1 text-xs font-normal text-muted-foreground">
                    / {platformMetrics.totalCollectibles}
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-xs text-muted-foreground">Escrowed Bids</p>
                <p className="mt-1 text-xl font-bold text-foreground">
                  {formatSol(platformMetrics.totalEscrowed)}
                </p>
              </div>
              <div className="rounded-xl border border-border bg-background/60 p-3">
                <p className="text-xs text-muted-foreground">Collector Clubs</p>
                <p className="mt-1 text-xl font-bold text-foreground">
                  {platformMetrics.totalClubs}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">
              Collectibles &amp; Pool by Auction
            </CardTitle>
            <CardDescription className="text-xs">
              Items count &amp; total SOL pool across active auctions
            </CardDescription>
          </CardHeader>
          <CardContent>
            {chartData.length === 0 ? (
              <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                No auctions created yet
              </div>
            ) : (
              <ChartContainer config={exploreChartConfig} className="h-44 w-full">
                <BarChart data={chartData} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis
                    dataKey="name"
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                  />
                  <YAxis tickLine={false} axisLine={false} fontSize={11} />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar
                    dataKey="items"
                    fill="var(--color-items)"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="poolSol"
                    fill="var(--color-poolSol)"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Main Explore Tabs + Search/Filters */}
      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="space-y-4">
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card/60 p-3.5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <TabsList>
              <TabsTrigger value="auctions">
                <Gavel className="h-3.5 w-3.5" />
                Auctions ({auctionSummaries.length})
              </TabsTrigger>
              <TabsTrigger value="collectibles">
                <Package className="h-3.5 w-3.5" />
                Collectibles ({data?.assets.length ?? 0})
              </TabsTrigger>
              <TabsTrigger value="clubs">
                <Lock className="h-3.5 w-3.5" />
                Collector Clubs ({data?.groups.length ?? 0})
              </TabsTrigger>
            </TabsList>

            <div className="relative w-full lg:w-80">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  tab === 'auctions'
                    ? 'Search auction ID, seller, item title...'
                    : tab === 'clubs'
                      ? 'Search clubs by ID or address...'
                      : 'Search collectibles by title, category...'
                }
                className="pl-9 pr-8"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {tab !== 'clubs' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs text-muted-foreground">Visibility:</span>
                {(
                  [
                    ['all', 'All'],
                    ['public', 'Public'],
                    ['gated', 'Club-Gated'],
                  ] as const
                ).map(([key, label]) => (
                  <Button
                    key={key}
                    size="xs"
                    variant={visibilityFilter === key ? 'default' : 'outline'}
                    onClick={() => setVisibilityFilter(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>

              {tab === 'auctions' ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs text-muted-foreground">State:</span>
                  {(
                    [
                      ['all', 'All'],
                      ['running', 'Running Now'],
                      ['upcoming', 'Has Upcoming'],
                      ['settled', 'Completed'],
                    ] as const
                  ).map(([key, label]) => (
                    <Button
                      key={key}
                      size="xs"
                      variant={auctionStatusFilter === key ? 'secondary' : 'ghost'}
                      onClick={() => setAuctionStatusFilter(key)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs text-muted-foreground">Status:</span>
                  {(
                    [
                      ['all', 'Any'],
                      ['live', 'Live'],
                      ['upcoming', 'Upcoming'],
                      ['ready', 'Ready to Settle'],
                      ['settled', 'Settled'],
                    ] as const
                  ).map(([key, label]) => (
                    <Button
                      key={key}
                      size="xs"
                      variant={assetStatusFilter === key ? 'secondary' : 'ghost'}
                      onClick={() => setAssetStatusFilter(key)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </div>

        {isLoading ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-72 w-full rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertDescription>
              Failed to reach Solana RPC. Ensure Surfpool or Devnet RPC is running.
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {/* AUCTIONS VIEW */}
            <TabsContent value="auctions">
              {filteredAuctions.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Gavel />
                    </EmptyMedia>
                    <EmptyTitle>No auctions match your filters</EmptyTitle>
                    <EmptyDescription>
                      Create an auction in Seller Studio or adjust your filters.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button asChild size="sm">
                      <Link href="/studio">Open Seller Studio</Link>
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {filteredAuctions.map((s) => {
                    const isGated =
                      s.auction.data.visibility === Visibility.GroupGated;
                    const thumbs = s.items
                      .map((item) => metaMap[item.address]?.metadata?.photos[0])
                      .filter((u): u is string => Boolean(u));
                    const previewSlots = s.items.slice(0, 3);

                    return (
                      <Link
                        key={s.auction.address}
                        href={`/auctions/${s.auction.address}`}
                        className="group block h-full"
                      >
                        <Card className="h-full justify-between transition hover:ring-foreground/30">
                          <CardHeader className="space-y-2 pb-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Badge variant={isGated ? 'secondary' : 'outline'}>
                                {isGated ? (
                                  <>
                                    <Lock className="h-3 w-3" /> Club-Gated
                                  </>
                                ) : (
                                  <>
                                    <Globe className="h-3 w-3" /> Public
                                  </>
                                )}
                              </Badge>
                              <Badge
                                variant="outline"
                                className={
                                  s.live > 0
                                    ? 'border-neutral-400/50 bg-neutral-100/15 text-foreground'
                                    : s.upcoming > 0
                                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                                      : ''
                                }
                              >
                                {s.live > 0
                                  ? `${s.live} Live`
                                  : s.upcoming > 0
                                    ? `${s.upcoming} Upcoming`
                                    : s.ready > 0
                                      ? `${s.ready} Ready to Settle`
                                      : s.items.length > 0
                                        ? 'Settled'
                                        : 'No Items Yet'}
                              </Badge>
                            </div>

                            <div>
                              <CardTitle className="text-lg">
                                Auction #{s.auction.data.auctionId.toString()}
                              </CardTitle>
                              <CardDescription className="text-xs">
                                Seller: {shortenAddress(s.auction.data.seller)}
                                {s.linkedGroup
                                  ? ` · Club #${s.linkedGroup.groupId.toString()} (${formatSol(s.linkedGroup.entryDeposit)})`
                                  : ''}
                              </CardDescription>
                            </div>
                          </CardHeader>

                          <CardContent className="space-y-3">
                            {/* Photo mosaic of items inside this auction */}
                            {s.items.length === 0 ? (
                              <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-border bg-background/50 text-xs text-muted-foreground">
                                Empty auction container — 0 items listed
                              </div>
                            ) : (
                              <div className="grid grid-cols-3 gap-2">
                                {previewSlots.map((item, idx) => {
                                  const img =
                                    metaMap[item.address]?.metadata?.photos[0] ??
                                    thumbs[idx];
                                  return (
                                    <div
                                      key={item.address}
                                      className="relative aspect-square overflow-hidden rounded-lg border border-border bg-background"
                                    >
                                      {img ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                          src={img}
                                          alt={`Asset #${item.data.assetId.toString()}`}
                                          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                                        />
                                      ) : (
                                        <div className="flex h-full items-center justify-center text-muted-foreground">
                                          <ImageIcon className="h-4 w-4 opacity-60" />
                                        </div>
                                      )}
                                      {idx === 2 && s.items.length > 3 ? (
                                        <div className="absolute inset-0 flex items-center justify-center bg-black/65 text-xs font-semibold text-white">
                                          +{s.items.length - 3}
                                        </div>
                                      ) : null}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                              <div>
                                <p className="text-muted-foreground">
                                  {s.items.length}{' '}
                                  {s.items.length === 1 ? 'item' : 'items'} ·{' '}
                                  {formatSol(s.poolLamports)} pool
                                </p>
                              </div>
                              <span className="inline-flex items-center gap-1 font-medium text-foreground group-hover:translate-x-0.5 transition">
                                View items <ArrowRight className="h-3.5 w-3.5" />
                              </span>
                            </div>
                          </CardContent>
                        </Card>
                      </Link>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            {/* ALL COLLECTIBLES VIEW */}
            <TabsContent value="collectibles">
              {filteredAssets.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Package />
                    </EmptyMedia>
                    <EmptyTitle>No collectibles match your filters</EmptyTitle>
                    <EmptyDescription>
                      Try clearing the search query or switching status/visibility filters.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {filteredAssets.map((item) => (
                    <AssetCard
                      key={item.address}
                      assetAddress={item.address}
                      asset={item.data}
                      auction={auctionByAddress.get(item.data.auction)}
                      nowSec={nowSec}
                    />
                  ))}
                </div>
              )}
            </TabsContent>

            {/* COLLECTOR CLUBS VIEW */}
            <TabsContent value="clubs">
              {filteredGroups.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Lock />
                    </EmptyMedia>
                    <EmptyTitle>No collector clubs found</EmptyTitle>
                    <EmptyDescription>
                      Create a deposit-gated club in Seller Studio to host private member auctions.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {filteredGroups.map((g) => (
                    <Link key={g.address} href={`/groups/${g.address}`}>
                      <Card className="h-full transition hover:ring-foreground/30">
                        <CardHeader className="pb-2">
                          <div className="flex items-center justify-between">
                            <Badge variant="secondary">
                              <Lock className="h-3 w-3" /> Collector Club
                            </Badge>
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Users className="h-3.5 w-3.5" />
                              {memberCountByGroup.get(g.address) ?? 0} members
                            </span>
                          </div>
                          <CardTitle className="mt-2 text-lg">
                            Club #{g.data.groupId.toString()}
                          </CardTitle>
                          <CardDescription className="text-xs">
                            Seller: {shortenAddress(g.data.seller)} ·{' '}
                            {auctionCountByGroup.get(g.address) ?? 0} club auctions
                          </CardDescription>
                        </CardHeader>
                        <CardContent>
                          <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                            <span className="text-muted-foreground">
                              Refundable entry deposit
                            </span>
                            <span className="font-semibold text-foreground">
                              {formatSol(g.data.entryDeposit)}
                            </span>
                          </div>
                        </CardContent>
                      </Card>
                    </Link>
                  ))}
                </div>
              )}
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}
