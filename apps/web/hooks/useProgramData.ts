'use client';

import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { createSolanaRpc } from '@solana/kit';
import {
  SOLANA_CLUSTER,
  SOLANA_RPC_URL,
  fetchAllProgramAccounts,
} from '@/lib/solana';

export function useProgramData() {
  return useSWR(
    ['program-accounts', SOLANA_CLUSTER, SOLANA_RPC_URL],
    () => fetchAllProgramAccounts(SOLANA_RPC_URL),
    {
      refreshInterval: 10_000,
      revalidateOnFocus: true,
    },
  );
}

/** Measures offset (seconds) between Solana chain blockTime and local browser clock. */
export function useChainClockOffset(): number {
  const [offsetSec, setOffsetSec] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function syncClock() {
      try {
        const rpc = createSolanaRpc(SOLANA_RPC_URL);
        const slot = await rpc.getSlot({ commitment: 'confirmed' }).send();
        const blockTime = await rpc.getBlockTime(slot).send();
        if (!cancelled && blockTime !== null) {
          const localNow = Math.floor(Date.now() / 1000);
          setOffsetSec(Number(blockTime) - localNow);
        }
      } catch {
        // Fallback to 0 offset if local node does not report blockTime yet.
      }
    }
    syncClock();
    const timer = setInterval(syncClock, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return offsetSec;
}
