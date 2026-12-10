'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  address,
  lamports,
  type Address,
  type Lamports,
} from '@solana/kit';
import { useAction, useClient } from '@solana/react';
import { useTrackedDataSWR } from '@solana/react/swr';
import {
  WalletReadyGate,
  useConnect,
  useConnectedWallet,
  useDisconnect,
  useWallets,
} from '@solana/kit-plugin-wallet/react';
import { ChevronDown, Droplets, Gavel, LogOut, Wallet } from 'lucide-react';
import type { AppClient } from '@/app/providers';
import { useToast } from '@/components/ToastProvider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { SOLANA_CLUSTER, formatSol, shortenAddress } from '@/lib/solana';
import { cn } from '@/lib/utils';

function WalletBalance({ walletAddress }: { walletAddress: Address }) {
  const { rpc, rpcSubscriptions } = useClient<AppClient>();
  const spec = useMemo(
    () => ({
      initialValueSource: rpc.getBalance(walletAddress, { commitment: 'confirmed' }),
      initialValueMapper: (value: Lamports) => value,
      streamSource: rpcSubscriptions.accountNotifications(walletAddress, {
        commitment: 'confirmed',
      }),
      streamValueMapper: (acc: { lamports: Lamports }) => acc.lamports,
    }),
    [rpc, rpcSubscriptions, walletAddress],
  );
  const { data } = useTrackedDataSWR(
    ['balance', SOLANA_CLUSTER, walletAddress],
    spec,
  );
  if (data == null) return null;
  return (
    <span className="text-xs font-medium text-foreground">
      {formatSol(data.value)}
    </span>
  );
}

function WalletControls() {
  const client = useClient<AppClient>();
  const { notify } = useToast();
  const wallets = useWallets(client);
  const connected = useConnectedWallet(client);
  const { dispatch: connect, isRunning: isConnecting } = useConnect(client);
  const { dispatch: disconnect } = useDisconnect(client);

  const connectedAddr = connected?.account.address
    ? address(connected.account.address)
    : null;

  const { dispatch: requestAirdrop, isRunning: isAirdropping } = useAction(
    async (_signal: AbortSignal, target: Address) => {
      try {
        const sig = await client.rpc
          .requestAirdrop(target, lamports(1_000_000_000n))
          .send();
        notify({
          title: 'Airdropped 1 SOL',
          description: `Signature: ${shortenAddress(sig)}`,
          kind: 'success',
        });
        return sig;
      } catch (err) {
        notify({
          title: 'Airdrop rate-limited or unavailable',
          description:
            SOLANA_CLUSTER === 'devnet'
              ? 'Use faucet.solana.com for Devnet test SOL.'
              : err instanceof Error
                ? err.message
                : 'Ensure local Surfpool is running.',
          kind: 'error',
        });
        return null;
      }
    },
  );

  if (connected && connectedAddr) {
    return (
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={isAirdropping}
          onClick={() => requestAirdrop(connectedAddr)}
          title="Request 1 test SOL"
        >
          <Droplets className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">
            {isAirdropping ? 'Airdropping...' : 'Faucet +1 SOL'}
          </span>
          <span className="sm:hidden">+1 SOL</span>
        </Button>
        <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-1">
          <WalletBalance walletAddress={connectedAddr} />
          <span className="text-xs text-muted-foreground">
            {shortenAddress(connectedAddr)}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => disconnect()}
            title="Disconnect wallet"
            className="text-muted-foreground hover:text-destructive"
          >
            <LogOut className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" disabled={isConnecting}>
          <Wallet className="h-4 w-4" />
          {isConnecting ? 'Connecting...' : 'Connect Wallet'}
          <ChevronDown className="h-3.5 w-3.5 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Select Solana Wallet</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {wallets.length === 0 ? (
          <div className="px-2 py-3 text-xs text-muted-foreground">
            No Wallet Standard extension detected. Install Solflare or Backpack for Localnet.
          </div>
        ) : (
          wallets.map((w) => (
            <DropdownMenuItem
              key={w.name}
              onClick={() => connect(w)}
              className="flex items-center justify-between"
            >
              <span>{w.name}</span>
              <span className="text-xs text-muted-foreground">Connect</span>
            </DropdownMenuItem>
          ))
        )}
        {SOLANA_CLUSTER === 'localnet' ? (
          <>
            <DropdownMenuSeparator />
            <div className="px-2 py-1.5 text-[11px] leading-relaxed text-muted-foreground">
              Localnet RPC: http://127.0.0.1:8899. Use Surfpool Local Wallet or switch your wallet extension to Localhost.
            </div>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Navbar() {
  const client = useClient<AppClient>();
  const pathname = usePathname();

  const navLinks = [
    { href: '/', label: 'Explore' },
    { href: '/studio', label: 'Seller Studio' },
    { href: '/bids', label: 'My Bids & Refunds' },
  ];

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-border bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2 font-bold text-foreground">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Gavel className="h-4 w-4" />
            </span>
            <span>CollectibleBid</span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {navLinks.map((item) => {
              const active =
                item.href === '/'
                  ? pathname === '/' || pathname.startsWith('/auctions')
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-sm transition',
                    active
                      ? 'bg-secondary font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <Badge variant="outline">{SOLANA_CLUSTER.toUpperCase()}</Badge>
          <WalletReadyGate
            client={client}
            fallback={
              <span className="text-xs text-muted-foreground">
                Checking wallet...
              </span>
            }
          >
            <WalletControls />
          </WalletReadyGate>
        </div>
      </div>
    </header>
  );
}
