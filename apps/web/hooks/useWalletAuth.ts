'use client';

import { useCallback } from 'react';
import { useClient } from '@solana/react';
import { useSignMessage } from '@solana/kit-plugin-wallet/react';
import type { AppClient } from '@/app/providers';
import { toBase64 } from '@/lib/solana';

export function useWalletAuth() {
  const client = useClient<AppClient>();
  const { dispatchAsync: signMessage, isRunning } = useSignMessage(client);

  const signAuthChallenge = useCallback(
    async (params: {
      action: 'save-contact' | 'unlock-fulfillment' | 'update-profile';
      walletAddress: string;
      assetPda?: string;
    }) => {
      const nonceRes = await fetch('/api/auth/nonce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      if (!nonceRes.ok) {
        const err = (await nonceRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? 'Failed to request auth challenge.');
      }
      const { nonce, message } = (await nonceRes.json()) as {
        nonce: string;
        message: string;
      };
      const sigBytes = await signMessage(new TextEncoder().encode(message));
      return {
        nonce,
        signatureBase64: toBase64(new Uint8Array(sigBytes)),
      };
    },
    [signMessage],
  );

  return { signAuthChallenge, isSigning: isRunning };
}
