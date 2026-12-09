'use client';

import { useEffect, useState } from 'react';
import { bytesToHex, type Asset } from '@auction/sdk';
import type { KeyedAccount } from '@/lib/solana';
import { fetchAndVerifyMetadata, type CollectibleMetadata } from '@/lib/metadata';

export interface AssetMetadataEntry {
  metadata: CollectibleMetadata | null;
  verified: boolean;
  error?: string;
  loading: boolean;
}

const memoryCache = new Map<
  string,
  { metadata: CollectibleMetadata | null; verified: boolean; error?: string }
>();

function cacheKey(uri: string, hash: ArrayLike<number>): string {
  return `${uri}::${bytesToHex(Uint8Array.from(hash))}`;
}

export function useAssetMetadata(
  descriptionUri?: string,
  descriptionHash?: ArrayLike<number>,
): AssetMetadataEntry {
  const key =
    descriptionUri && descriptionHash
      ? cacheKey(descriptionUri, descriptionHash)
      : null;

  const [entry, setEntry] = useState<AssetMetadataEntry>(() => {
    if (!key) return { metadata: null, verified: false, loading: false };
    const cached = memoryCache.get(key);
    return cached
      ? { ...cached, loading: false }
      : { metadata: null, verified: false, loading: true };
  });

  useEffect(() => {
    if (!key || !descriptionUri || !descriptionHash) {
      setEntry({ metadata: null, verified: false, loading: false });
      return;
    }

    const cached = memoryCache.get(key);
    if (cached) {
      setEntry({ ...cached, loading: false });
      return;
    }

    let active = true;
    setEntry((prev) => ({ ...prev, loading: true }));
    fetchAndVerifyMetadata(descriptionUri, descriptionHash).then((res) => {
      memoryCache.set(key, res);
      if (active) {
        setEntry({ ...res, loading: false });
      }
    });

    return () => {
      active = false;
    };
  }, [key, descriptionUri, descriptionHash]);

  return entry;
}

export function useAssetMetadataMap(
  assets: ReadonlyArray<KeyedAccount<Asset>>,
): Record<string, AssetMetadataEntry> {
  const [map, setMap] = useState<Record<string, AssetMetadataEntry>>({});
  const signature = assets
    .map((a) => `${a.address}:${cacheKey(a.data.descriptionUri, a.data.descriptionHash)}`)
    .join('|');

  useEffect(() => {
    if (assets.length === 0) {
      setMap({});
      return;
    }

    let active = true;
    const initial: Record<string, AssetMetadataEntry> = {};
    const pending: Array<{ item: KeyedAccount<Asset>; key: string }> = [];

    for (const item of assets) {
      const key = cacheKey(item.data.descriptionUri, item.data.descriptionHash);
      const cached = memoryCache.get(key);
      if (cached) {
        initial[item.address] = { ...cached, loading: false };
      } else {
        initial[item.address] = {
          metadata: null,
          verified: false,
          loading: true,
        };
        pending.push({ item, key });
      }
    }

    setMap(initial);

    for (const { item, key } of pending) {
      fetchAndVerifyMetadata(
        item.data.descriptionUri,
        item.data.descriptionHash,
      ).then((res) => {
        memoryCache.set(key, res);
        if (!active) return;
        setMap((prev) => ({
          ...prev,
          [item.address]: { ...res, loading: false },
        }));
      });
    }

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return map;
}
