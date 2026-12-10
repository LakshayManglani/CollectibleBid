'use client';

import React from 'react';
import { createClient } from '@solana/kit';
import { solanaRpc } from '@solana/kit-plugin-rpc';
import { walletSigner } from '@solana/kit-plugin-wallet';
import { ClientProvider } from '@solana/react';
import { ToastProvider } from '@/components/ToastProvider';
import { registerSurfpoolLocalWallet } from '@/lib/localWallet';
import { SOLANA_CHAIN, SOLANA_RPC_URL, SOLANA_WS_URL } from '@/lib/solana';

if (typeof window !== 'undefined') {
  void registerSurfpoolLocalWallet();
}

export const client = createClient()
  .use(walletSigner({ chain: SOLANA_CHAIN }))
  .use(
    solanaRpc({
      rpcUrl: SOLANA_RPC_URL,
      rpcSubscriptionsUrl: SOLANA_WS_URL,
      transactionConfig: {
        version: 0,
      },
    }),
  );

export type AppClient = Awaited<typeof client>;

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </ClientProvider>
  );
}
