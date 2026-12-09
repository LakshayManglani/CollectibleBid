'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, ShieldCheck } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { formatSol, type SimulationSummary } from '@/lib/solana';

export interface TxCostBreakdown {
  title: string;
  subtitle?: string;
  primaryAmountLabel?: string;
  primaryAmountLamports?: bigint;
  rentDepositLamports?: bigint;
  reclaimedNote?: string;
}

export function TxPreviewDialog({
  open,
  breakdown,
  simulation,
  isSimulating,
  isSending,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  breakdown: TxCostBreakdown | null;
  simulation: SimulationSummary | null;
  isSimulating: boolean;
  isSending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!breakdown) return null;

  const primary = breakdown.primaryAmountLamports ?? 0n;
  const rent = breakdown.rentDepositLamports ?? 0n;
  const fee = simulation?.estimatedFeeLamports ?? 5_000n;
  const totalOut = primary + rent + fee;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isSending) onCancel();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-foreground" />
            <span>{breakdown.title}</span>
          </DialogTitle>
          {breakdown.subtitle ? (
            <DialogDescription>{breakdown.subtitle}</DialogDescription>
          ) : null}
        </DialogHeader>

        <div className="space-y-2.5 rounded-xl border border-border bg-background/70 p-4 text-sm">
          {breakdown.primaryAmountLabel ? (
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                {breakdown.primaryAmountLabel}
              </span>
              <span className="font-medium text-foreground">
                {formatSol(primary)}
              </span>
            </div>
          ) : null}
          {rent > 0n ? (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Account rent deposit</span>
              <span className="font-medium text-foreground">
                {formatSol(rent)}
              </span>
            </div>
          ) : null}
          <div className="flex justify-between">
            <span className="text-muted-foreground">Estimated network fee</span>
            <span className="font-medium text-foreground">{formatSol(fee)}</span>
          </div>
          <Separator />
          <div className="flex justify-between font-semibold">
            <span className="text-foreground">Total SOL leaving wallet</span>
            <span className="text-foreground">{formatSol(totalOut)}</span>
          </div>
          {breakdown.reclaimedNote ? (
            <p className="pt-1 text-xs text-muted-foreground">
              {breakdown.reclaimedNote}
            </p>
          ) : null}
        </div>

        <div>
          {isSimulating ? (
            <p className="text-xs text-muted-foreground">
              Simulating transaction on RPC...
            </p>
          ) : simulation?.ok ? (
            <Alert>
              <CheckCircle2 className="h-4 w-4" />
              <AlertDescription>
                Simulation passed ({simulation.unitsConsumed.toLocaleString()} CU)
              </AlertDescription>
            </Alert>
          ) : (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                {simulation?.errorMessage ?? 'Simulation failed. Check inputs.'}
              </AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={isSending}>
            Cancel
          </Button>
          <Button
            onClick={onConfirm}
            disabled={isSimulating || isSending || !simulation?.ok}
          >
            {isSending ? 'Approve in Wallet...' : 'Approve & Sign'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
