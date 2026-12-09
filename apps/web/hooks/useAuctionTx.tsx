'use client';

import { useCallback, useState } from 'react';
import { type Instruction } from '@solana/kit';
import { useClient } from '@solana/react';
import { decodeAuctionError } from '@auction/sdk';
import type { AppClient } from '@/app/providers';
import { useToast } from '@/components/ToastProvider';
import {
  TxPreviewDialog,
  type TxCostBreakdown,
} from '@/components/TxPreviewDialog';
import {
  shortenAddress,
  simulateInstructions,
  type SimulationSummary,
} from '@/lib/solana';

interface PendingTx {
  instructions: Instruction[];
  breakdown: TxCostBreakdown;
  onSuccess?: (signature: string) => void | Promise<void>;
}

export function useAuctionTx() {
  const client = useClient<AppClient>();
  const { notify } = useToast();
  const [pending, setPending] = useState<PendingTx | null>(null);
  const [simulation, setSimulation] = useState<SimulationSummary | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const previewAndSend = useCallback(
    async (params: PendingTx) => {
      const state = client.wallet.getState();
      if (!state.connected?.signer) {
        notify({
          title: 'Wallet not connected',
          description: 'Connect Phantom or Solflare first.',
          kind: 'error',
        });
        return;
      }

      setPending(params);
      setSimulation(null);
      setIsSimulating(true);

      const sim = await simulateInstructions({
        payer: client.payer,
        instructions: params.instructions,
      });

      setSimulation(sim);
      setIsSimulating(false);
    },
    [client, notify],
  );

  const handleConfirm = useCallback(async () => {
    if (!pending) return;
    setIsSending(true);
    try {
      const result = await client.sendTransaction(pending.instructions);
      const sig = result.context.signature;
      notify({
        title: `${pending.breakdown.title} confirmed`,
        description: `Tx: ${shortenAddress(sig)}`,
        kind: 'success',
      });
      const callback = pending.onSuccess;
      setPending(null);
      setSimulation(null);
      if (callback) {
        await callback(sig);
      }
    } catch (err) {
      const decoded = decodeAuctionError(err);
      notify({
        title: 'Transaction failed',
        description: decoded.message,
        kind: 'error',
      });
    } finally {
      setIsSending(false);
    }
  }, [client, notify, pending]);

  const handleCancel = useCallback(() => {
    if (isSending) return;
    setPending(null);
    setSimulation(null);
  }, [isSending]);

  const txModal = (
    <TxPreviewDialog
      open={pending !== null}
      breakdown={pending?.breakdown ?? null}
      simulation={simulation}
      isSimulating={isSimulating}
      isSending={isSending}
      onCancel={handleCancel}
      onConfirm={handleConfirm}
    />
  );

  return { previewAndSend, txModal, isBusy: isSimulating || isSending };
}
