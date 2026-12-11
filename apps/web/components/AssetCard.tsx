'use client';

import React from 'react';
import Link from 'next/link';
import {
  Clock,
  Globe,
  Image as ImageIcon,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { isSome, type Address } from '@solana/kit';
import { AssetStatus, Visibility, type Asset, type Auction } from '@auction/sdk';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { useAssetMetadata } from '@/hooks/useAssetMetadata';
import { formatSol } from '@/lib/solana';
import { cn } from '@/lib/utils';

function formatShortRemaining(secondsLeft: number): string {
  if (secondsLeft <= 0) return 'Ended';
  const d = Math.floor(secondsLeft / 86400);
  const h = Math.floor((secondsLeft % 86400) / 3600);
  const m = Math.floor((secondsLeft % 3600) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${Math.max(1, m)}m left`;
}

export function AssetCard({
  assetAddress,
  asset,
  auction,
  nowSec,
}: {
  assetAddress: Address;
  asset: Asset;
  auction?: Auction;
  nowSec: number;
}) {
  const { metadata: meta, verified, loading } = useAssetMetadata(
    asset.descriptionUri,
    asset.descriptionHash,
  );

  const start = Number(asset.startTime);
  const end = Number(asset.endTime);
  const hasBid = isSome(asset.highestBidder);
  const isSettled = asset.status === AssetStatus.Settled;
  const statusBadge = isSettled
    ? { label: 'Settled', className: 'border-border bg-secondary text-secondary-foreground' }
    : nowSec < start
      ? { label: 'Upcoming', className: 'border-amber-500/40 bg-amber-500/15 text-amber-300' }
      : nowSec >= end
        ? { label: 'Ready to Settle', className: 'border-border bg-muted text-foreground' }
        : { label: 'Live', className: 'border-neutral-400/50 bg-neutral-100/15 text-white' };

  const currentPrice = hasBid ? asset.highestBid : asset.startingPrice;
  const isGated = auction?.visibility === Visibility.GroupGated;

  return (
    <Link href={`/assets/${assetAddress}`} className="group block h-full">
      <Card className="h-full gap-0 overflow-hidden p-0 transition duration-200 hover:ring-foreground/30">
        <div className="relative aspect-[4/3] w-full overflow-hidden border-b border-border bg-background">
          {meta?.photos[0] ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={meta.photos[0]}
              alt={meta.title}
              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <ImageIcon className="h-5 w-5 opacity-60" />
              <span>{loading ? 'Loading IPFS media...' : 'No preview image'}</span>
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 to-transparent" />
          <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
            <Badge variant="outline" className={cn('backdrop-blur', statusBadge.className)}>
              {statusBadge.label}
            </Badge>
            <Badge variant="secondary" className="backdrop-blur">
              {isGated ? (
                <>
                  <Lock className="h-3 w-3" /> Club
                </>
              ) : (
                <>
                  <Globe className="h-3 w-3" /> Public
                </>
              )}
            </Badge>
          </div>
          {!loading ? (
            <div className="absolute top-2.5 right-2.5">
              {verified ? (
                <span
                  title="SHA-256 hash verified"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background/85 text-foreground backdrop-blur"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                </span>
              ) : (
                <span
                  title="Metadata unverified or unavailable"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-rose-500/40 bg-rose-950/80 text-rose-300 backdrop-blur"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                </span>
              )}
            </div>
          ) : null}
        </div>

        <div className="flex flex-1 flex-col p-4">
          <h3 className="line-clamp-1 text-base font-semibold text-foreground group-hover:text-muted-foreground">
            {meta?.title ?? `Asset #${asset.assetId.toString()}`}
          </h3>

          <p className="mt-1 line-clamp-2 min-h-[2.25rem] text-xs leading-relaxed text-muted-foreground">
            {meta?.description ?? asset.descriptionUri}
          </p>

          {meta ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <Badge variant="secondary">{meta.condition}</Badge>
              <Badge variant="outline">{meta.category}</Badge>
            </div>
          ) : null}

          <div className="mt-auto pt-3">
            <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
              <div>
                <p className="text-[11px] text-muted-foreground">
                  {hasBid ? 'Highest bid' : 'Starting price'}
                </p>
                <p className="text-sm font-semibold text-foreground">
                  {formatSol(currentPrice)}
                </p>
              </div>
              <div className="text-right">
                <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Clock className="h-3 w-3" />
                  {isSettled
                    ? 'Closed'
                    : nowSec < start
                      ? 'Starts soon'
                      : formatShortRemaining(end - nowSec)}
                </p>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </Link>
  );
}
