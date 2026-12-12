'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { isSome } from '@solana/kit';
import { useClient } from '@solana/react';
import { useConnectedWallet } from '@solana/kit-plugin-wallet/react';
import {
  AssetStatus,
  Visibility,
  findAssetPda,
  getAddAssetInstructionAsync,
  getCloseSettledAssetInstructionAsync,
  getCreateAuctionInstructionAsync,
  getCreateGroupInstructionAsync,
  getRemoveAssetInstructionAsync,
  hexToBytes,
} from '@auction/sdk';
import {
  AlertTriangle,
  ArrowRight,
  Coins,
  ExternalLink,
  Gavel,
  Globe,
  Image as ImageIcon,
  LayoutDashboard,
  Lock,
  MessageSquare,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import type { AppClient } from '@/app/providers';
import { SearchSelect, type SearchSelectOption } from '@/components/SearchSelect';
import { useToast } from '@/components/ToastProvider';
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useAssetMetadataMap } from '@/hooks/useAssetMetadata';
import { useAuctionTx } from '@/hooks/useAuctionTx';
import { useProgramData } from '@/hooks/useProgramData';
import { useWalletAuth } from '@/hooks/useWalletAuth';
import { formatSol, shortenAddress, solStringToLamports } from '@/lib/solana';
import { cn } from '@/lib/utils';

type StudioSection =
  | 'overview'
  | 'clubs'
  | 'auctions'
  | 'add-asset'
  | 'assets'
  | 'fulfillment';

type AssetFilter = 'all' | 'open' | 'settled' | 'reclaimable';

const studioChartConfig = {
  bidSol: {
    label: 'Active / Floor SOL',
    color: 'var(--chart-1)',
  },
  refundsSol: {
    label: 'Pending Refunds SOL',
    color: 'var(--chart-3)',
  },
} satisfies ChartConfig;

export default function SellerStudioPage() {
  const client = useClient<AppClient>();
  const connected = useConnectedWallet(client);
  const { notify } = useToast();
  const { data, mutate } = useProgramData();
  const { previewAndSend, txModal, isBusy } = useAuctionTx();
  const { signAuthChallenge, isSigning } = useWalletAuth();

  const walletAddr = connected?.account.address;
  const [section, setSection] = useState<StudioSection>('overview');

  // Modal controls for compact dashboard forms
  const [createClubOpen, setCreateClubOpen] = useState(false);
  const [createAuctionOpen, setCreateAuctionOpen] = useState(false);

  // Step 1: Club form
  const [groupIdInput, setGroupIdInput] = useState(() =>
    String(Math.floor(Date.now() / 1000)),
  );
  const [entryDepositSol, setEntryDepositSol] = useState('0.2');

  // Step 2: Auction form
  const [auctionIdInput, setAuctionIdInput] = useState(() =>
    String(Math.floor(Date.now() / 1000) + 1),
  );
  const [visibility, setVisibility] = useState<Visibility>(Visibility.Public);
  const [selectedGroupAddr, setSelectedGroupAddr] = useState('');

  // Step 3: Asset form
  const [selectedAuctionAddr, setSelectedAuctionAddr] = useState('');
  const [assetIdInput, setAssetIdInput] = useState('1');
  const [startingPriceSol, setStartingPriceSol] = useState('0.5');
  const [minIncrementSol, setMinIncrementSol] = useState('0.1');
  const [startOffsetMin, setStartOffsetMin] = useState('1');
  const [durationMin, setDurationMin] = useState('60');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [condition, setCondition] = useState('Mint');
  const [category, setCategory] = useState('Trading Cards');
  const [shippingRegion, setShippingRegion] = useState('Worldwide');
  const [privateContact, setPrivateContact] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [isUploading, setIsUploading] = useState(false);

  // Asset management + fulfillment
  const [assetSearch, setAssetSearch] = useState('');
  const [assetFilter, setAssetFilter] = useState<AssetFilter>('all');
  const [contactAssetAddr, setContactAssetAddr] = useState('');
  const [editContactChannel, setEditContactChannel] = useState('');

  const myGroups = useMemo(
    () =>
      (data?.groups ?? []).filter(
        (g) => walletAddr && g.data.seller === walletAddr,
      ),
    [data, walletAddr],
  );

  const myAuctions = useMemo(
    () =>
      (data?.auctions ?? []).filter(
        (a) => walletAddr && a.data.seller === walletAddr,
      ),
    [data, walletAddr],
  );

  const myAssets = useMemo(() => {
    const auctionSet = new Set(myAuctions.map((a) => a.address));
    return (data?.assets ?? []).filter((a) => auctionSet.has(a.data.auction));
  }, [data, myAuctions]);

  const assetMetaMap = useAssetMetadataMap(myAssets);

  const memberCountByGroup = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of data?.memberships ?? []) {
      counts.set(m.data.group, (counts.get(m.data.group) ?? 0) + 1);
    }
    return counts;
  }, [data]);

  const assetCountByAuction = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of myAssets) {
      counts.set(a.data.auction, (counts.get(a.data.auction) ?? 0) + 1);
    }
    return counts;
  }, [myAssets]);

  const groupByAddr = useMemo(
    () => new Map(myGroups.map((g) => [g.address, g])),
    [myGroups],
  );

  const auctionByAddr = useMemo(
    () => new Map(myAuctions.map((a) => [a.address, a])),
    [myAuctions],
  );

  const reclaimableAssets = useMemo(
    () =>
      myAssets.filter(
        (item) =>
          item.data.status === AssetStatus.Settled &&
          item.data.totalRefundable === 0n,
      ),
    [myAssets],
  );

  const openAssetsCount = useMemo(
    () => myAssets.filter((item) => item.data.status !== AssetStatus.Settled).length,
    [myAssets],
  );

  const settledAssetsCount = useMemo(
    () => myAssets.filter((item) => item.data.status === AssetStatus.Settled).length,
    [myAssets],
  );

  const totalPendingRefunds = useMemo(
    () => myAssets.reduce((acc, item) => acc + item.data.totalRefundable, 0n),
    [myAssets],
  );

  const totalEscrowedVolume = useMemo(
    () =>
      myAssets.reduce(
        (acc, item) =>
          acc + (isSome(item.data.highestBidder) ? item.data.highestBid : 0n),
        0n,
      ),
    [myAssets],
  );

  const overviewChartData = useMemo(() => {
    return myAssets.slice(0, 6).map((item) => {
      const meta = assetMetaMap[item.address]?.metadata;
      const hasBid = isSome(item.data.highestBidder);
      const val = hasBid ? item.data.highestBid : item.data.startingPrice;
      const shortTitle = meta?.title
        ? meta.title.slice(0, 12) + (meta.title.length > 12 ? '…' : '')
        : `#${item.data.assetId.toString()}`;
      return {
        label: shortTitle,
        bidSol: Number((Number(val) / 1_000_000_000).toFixed(3)),
        refundsSol: Number(
          (Number(item.data.totalRefundable) / 1_000_000_000).toFixed(3),
        ),
      };
    });
  }, [myAssets, assetMetaMap]);

  const clubOptions: SearchSelectOption[] = useMemo(
    () =>
      myGroups.map((g) => {
        const members = memberCountByGroup.get(g.address) ?? 0;
        return {
          value: g.address,
          title: `Club #${g.data.groupId.toString()}`,
          badge: `${formatSol(g.data.entryDeposit)} deposit`,
          badgeTone: 'neutral',
          subtitle: `${members} ${members === 1 ? 'member' : 'members'} · ${shortenAddress(g.address)}`,
          keywords: `${g.data.groupId.toString()} ${g.address}`,
        };
      }),
    [myGroups, memberCountByGroup],
  );

  const auctionOptions: SearchSelectOption[] = useMemo(
    () =>
      myAuctions.map((a) => {
        const isGated = a.data.visibility === Visibility.GroupGated;
        const linkedClub =
          isGated && isSome(a.data.group)
            ? groupByAddr.get(a.data.group.value)
            : undefined;
        const count = assetCountByAuction.get(a.address) ?? 0;
        return {
          value: a.address,
          title: `Auction #${a.data.auctionId.toString()}`,
          badge: isGated ? 'Club-Gated' : 'Public',
          badgeTone: isGated ? 'violet' : 'emerald',
          subtitle: `${count} ${count === 1 ? 'asset' : 'assets'}${
            linkedClub ? ` · Club #${linkedClub.data.groupId.toString()}` : ''
          } · ${shortenAddress(a.address)}`,
          keywords: `${a.data.auctionId.toString()} ${a.address} ${isGated ? 'club gated' : 'public'}`,
        };
      }),
    [myAuctions, groupByAddr, assetCountByAuction],
  );

  const assetOptions: SearchSelectOption[] = useMemo(
    () =>
      myAssets.map((item) => {
        const metaEntry = assetMetaMap[item.address];
        const meta = metaEntry?.metadata;
        const hasBid = isSome(item.data.highestBidder);
        const settled = item.data.status === AssetStatus.Settled;
        const priceLabel = hasBid
          ? `Top ${formatSol(item.data.highestBid)}`
          : `Start ${formatSol(item.data.startingPrice)}`;
        return {
          value: item.address,
          title: meta?.title ?? `Asset #${item.data.assetId.toString()}`,
          imageUrl: meta?.photos[0] ?? null,
          showThumbnail: true,
          badge: settled ? 'Settled' : 'Open',
          badgeTone: settled ? 'neutral' : 'emerald',
          subtitle: `Asset #${item.data.assetId.toString()}${
            meta?.category ? ` · ${meta.category}` : ''
          } · ${priceLabel} · ${shortenAddress(item.address)}`,
          keywords: [
            meta?.title,
            meta?.category,
            meta?.condition,
            item.data.assetId.toString(),
            item.address,
            settled ? 'settled' : 'open',
          ]
            .filter(Boolean)
            .join(' '),
        };
      }),
    [myAssets, assetMetaMap],
  );

  const selectedContactAsset = useMemo(
    () => myAssets.find((a) => a.address === contactAssetAddr) ?? null,
    [myAssets, contactAssetAddr],
  );

  const filteredMyAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    return myAssets.filter((item) => {
      const settled = item.data.status === AssetStatus.Settled;
      const reclaimable = settled && item.data.totalRefundable === 0n;
      if (assetFilter === 'open' && settled) return false;
      if (assetFilter === 'settled' && !settled) return false;
      if (assetFilter === 'reclaimable' && !reclaimable) return false;

      if (q) {
        const meta = assetMetaMap[item.address]?.metadata;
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
  }, [myAssets, assetFilter, assetSearch, assetMetaMap]);

  const filePreviews = useMemo(
    () =>
      files.map((file) => ({
        name: file.name,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        url: URL.createObjectURL(file),
      })),
    [files],
  );

  useEffect(() => {
    return () => {
      for (const p of filePreviews) {
        URL.revokeObjectURL(p.url);
      }
    };
  }, [filePreviews]);

  const durationMinutesNum = Number(durationMin) || 0;
  const startOffsetMinutesNum = Math.max(1, Number(startOffsetMin) || 1);
  const estimatedEndDate = useMemo(() => {
    const startMs = Date.now() + startOffsetMinutesNum * 60_000;
    const endMs = startMs + Math.max(60, durationMinutesNum * 60) * 1000;
    return new Date(endMs);
  }, [startOffsetMinutesNum, durationMinutesNum]);

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    try {
      const groupId = BigInt(groupIdInput);
      const depositLamports = solStringToLamports(entryDepositSol);
      const ix = await getCreateGroupInstructionAsync({
        seller: client.payer,
        groupId,
        entryDeposit: depositLamports,
      });
      setCreateClubOpen(false);
      await previewAndSend({
        instructions: [ix],
        breakdown: {
          title: `Create Collector Club #${groupId.toString()}`,
          subtitle: `Members lock a refundable ${entryDepositSol} SOL deposit to join.`,
          primaryAmountLabel: 'Club deposit paid by you',
          primaryAmountLamports: 0n,
          rentDepositLamports: 1_500_000n,
        },
        onSuccess: () => {
          void mutate();
          setGroupIdInput(String(Math.floor(Date.now() / 1000)));
        },
      });
    } catch (err) {
      notify({
        title: 'Invalid club input',
        description: err instanceof Error ? err.message : 'Check inputs.',
        kind: 'error',
      });
    }
  }

  async function handleCreateAuction(e: React.FormEvent) {
    e.preventDefault();
    try {
      const auctionId = BigInt(auctionIdInput);
      const group =
        visibility === Visibility.GroupGated
          ? (selectedGroupAddr as Parameters<
              typeof getCreateAuctionInstructionAsync
            >[0]['group'])
          : undefined;
      if (visibility === Visibility.GroupGated && !group) {
        throw new Error('Select one of your collector clubs first.');
      }
      const ix = await getCreateAuctionInstructionAsync({
        seller: client.payer,
        auctionId,
        visibility,
        group,
      });
      setCreateAuctionOpen(false);
      await previewAndSend({
        instructions: [ix],
        breakdown: {
          title: `Create Auction #${auctionId.toString()}`,
          subtitle:
            visibility === Visibility.GroupGated
              ? 'Club-gated auction (only members can bid).'
              : 'Public auction (any wallet can bid).',
          primaryAmountLabel: 'Auction deposit',
          primaryAmountLamports: 0n,
          rentDepositLamports: 1_600_000n,
        },
        onSuccess: () => {
          void mutate();
          setAuctionIdInput(String(Math.floor(Date.now() / 1000) + 1));
        },
      });
    } catch (err) {
      notify({
        title: 'Invalid auction input',
        description: err instanceof Error ? err.message : 'Check inputs.',
        kind: 'error',
      });
    }
  }

  async function handleAddAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!walletAddr) return;
    try {
      if (!selectedAuctionAddr) {
        throw new Error('Select a target auction first.');
      }
      if (files.length === 0) {
        throw new Error('Upload at least 1 photo of the physical collectible.');
      }

      setIsUploading(true);
      const form = new FormData();
      for (const file of files) {
        form.append('images', file);
      }
      form.append(
        'metadata',
        JSON.stringify({
          title,
          description,
          condition,
          category,
          shippingRegion,
        }),
      );

      const uploadRes = await fetch('/api/ipfs/upload', {
        method: 'POST',
        body: form,
      });
      if (!uploadRes.ok) {
        const errBody = (await uploadRes.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errBody.error ?? 'Pinata IPFS upload failed.');
      }
      const { descriptionUri, descriptionHashHex } = (await uploadRes.json()) as {
        descriptionUri: string;
        descriptionHashHex: string;
      };
      setIsUploading(false);

      const auctionAddr = selectedAuctionAddr as Parameters<
        typeof findAssetPda
      >[0]['auction'];
      const assetId = BigInt(assetIdInput);
      const [assetPda] = await findAssetPda({ auction: auctionAddr, assetId });

      const now = Math.floor(Date.now() / 1000);
      const startTime = BigInt(now + Math.max(10, Number(startOffsetMin) * 60));
      const endTime = startTime + BigInt(Math.max(60, Number(durationMin) * 60));
      const startingPrice = solStringToLamports(startingPriceSol);
      const minIncrement = solStringToLamports(minIncrementSol);

      const ix = await getAddAssetInstructionAsync({
        seller: client.payer,
        auction: auctionAddr,
        assetId,
        startingPrice,
        minIncrement,
        startTime,
        endTime,
        descriptionUri,
        descriptionHash: hexToBytes(descriptionHashHex),
      });

      await previewAndSend({
        instructions: [ix],
        breakdown: {
          title: `Add Asset #${assetId.toString()}`,
          subtitle: `IPFS: ${descriptionUri}`,
          primaryAmountLabel: 'Asset escrow seed',
          primaryAmountLamports: 0n,
          rentDepositLamports: 3_500_000n,
        },
        onSuccess: async () => {
          if (privateContact.trim()) {
            try {
              const auth = await signAuthChallenge({
                action: 'save-contact',
                walletAddress: walletAddr,
                assetPda,
              });
              const res = await fetch('/api/fulfillment/contact', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  assetPda,
                  sellerWallet: walletAddr,
                  contactChannel: privateContact.trim(),
                  nonce: auth.nonce,
                  signatureBase64: auth.signatureBase64,
                }),
              });
              if (res.ok) {
                notify({
                  title: 'Private seller contact saved',
                  description: 'Only the settled winner can unlock this contact.',
                  kind: 'success',
                });
              }
            } catch (contactErr) {
              notify({
                title: 'Asset listed, contact not saved',
                description:
                  contactErr instanceof Error
                    ? contactErr.message
                    : 'Save private contact later.',
                kind: 'info',
              });
            }
          }
          setAssetIdInput((prev) => String(Number(prev) + 1));
          setTitle('');
          setDescription('');
          setPrivateContact('');
          setFiles([]);
          void mutate();
          setSection('assets');
        },
      });
    } catch (err) {
      setIsUploading(false);
      notify({
        title: 'Add asset failed',
        description: err instanceof Error ? err.message : 'Check inputs.',
        kind: 'error',
      });
    }
  }

  async function handleRemoveAsset(auctionAddr: string, assetAddr: string) {
    const ix = await getRemoveAssetInstructionAsync({
      seller: client.payer,
      auction: auctionAddr as Parameters<
        typeof getRemoveAssetInstructionAsync
      >[0]['auction'],
      asset: assetAddr as Parameters<
        typeof getRemoveAssetInstructionAsync
      >[0]['asset'],
    });
    await previewAndSend({
      instructions: [ix],
      breakdown: {
        title: 'Remove Zero-Bid Asset',
        subtitle: 'Closes the asset account and returns vault rent to your wallet.',
        primaryAmountLabel: 'SOL spent',
        primaryAmountLamports: 0n,
        reclaimedNote: 'Returns Asset + Vault rent deposits',
      },
      onSuccess: () => {
        void mutate();
      },
    });
  }

  async function handleCloseSettledAsset(auctionAddr: string, assetAddr: string) {
    const ix = await getCloseSettledAssetInstructionAsync({
      seller: client.payer,
      auction: auctionAddr as Parameters<
        typeof getCloseSettledAssetInstructionAsync
      >[0]['auction'],
      asset: assetAddr as Parameters<
        typeof getCloseSettledAssetInstructionAsync
      >[0]['asset'],
    });
    await previewAndSend({
      instructions: [ix],
      breakdown: {
        title: 'Reclaim Settled Storage Rent',
        subtitle: 'Closes settled Asset and empty Vault after all refunds were claimed.',
        primaryAmountLabel: 'SOL spent',
        primaryAmountLamports: 0n,
        reclaimedNote: 'Returns Asset + Vault rent deposits',
      },
      onSuccess: () => {
        void mutate();
      },
    });
  }

  async function handleSaveAssetContact(e: React.FormEvent) {
    e.preventDefault();
    if (!walletAddr) return;
    if (!contactAssetAddr) {
      notify({
        title: 'Select an asset first',
        description: 'Choose the collectible you want to update.',
        kind: 'error',
      });
      return;
    }
    if (!editContactChannel.trim()) return;
    try {
      const auth = await signAuthChallenge({
        action: 'save-contact',
        walletAddress: walletAddr,
        assetPda: contactAssetAddr,
      });
      const res = await fetch('/api/fulfillment/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assetPda: contactAssetAddr,
          sellerWallet: walletAddr,
          contactChannel: editContactChannel.trim(),
          nonce: auth.nonce,
          signatureBase64: auth.signatureBase64,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error ?? 'Failed to save private contact.');
      }
      setEditContactChannel('');
      notify({
        title: 'Private seller contact saved',
        description: 'Only the settled winner can unlock this contact.',
        kind: 'success',
      });
    } catch (err) {
      notify({
        title: 'Could not save contact',
        description: err instanceof Error ? err.message : 'Check signature.',
        kind: 'error',
      });
    }
  }

  function handleAppendFiles(picked: FileList | null) {
    if (!picked) return;
    const incoming = Array.from(picked);
    setFiles((prev) => [...prev, ...incoming].slice(0, 6));
  }

  function handleRemoveFile(index: number) {
    setFiles((prev) => prev.filter((_, idx) => idx !== index));
  }

  if (!walletAddr) {
    return (
      <div className="mx-auto max-w-xl px-4 py-12">
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutDashboard />
            </EmptyMedia>
            <EmptyTitle>Seller Studio</EmptyTitle>
            <EmptyDescription>
              Connect your seller wallet to create collector clubs, launch auctions,
              pin collectible photos to IPFS, and manage settlement fulfillment.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  }

  const navItems: Array<{
    key: StudioSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string | number;
  }> = [
    { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    { key: 'clubs', label: 'Collector Clubs', icon: Lock, badge: myGroups.length },
    { key: 'auctions', label: 'Auctions', icon: Gavel, badge: myAuctions.length },
    { key: 'add-asset', label: 'List Collectible', icon: Upload, badge: 'IPFS' },
    { key: 'assets', label: 'Listed Assets', icon: Package, badge: myAssets.length },
    { key: 'fulfillment', label: 'Fulfillment', icon: MessageSquare },
  ];

  const sectionMeta: Record<StudioSection, { title: string; subtitle: string }> = {
    overview: {
      title: 'Dashboard Overview',
      subtitle: 'Monitor your clubs, auctions, escrowed volume, and active listings.',
    },
    clubs: {
      title: 'Collector Clubs',
      subtitle: 'Step 1 (Optional): Create deposit-gated clubs with refundable entry deposits.',
    },
    auctions: {
      title: 'Auctions',
      subtitle: 'Step 2: Manage your public or club-gated auction containers.',
    },
    'add-asset': {
      title: 'List Physical Collectible',
      subtitle: 'Step 3: Pin photos + metadata to Pinata IPFS with SHA-256 verification on-chain.',
    },
    assets: {
      title: 'Listed Assets & Rent',
      subtitle: 'Manage open listings, remove zero-bid items, or reclaim rent after settlement.',
    },
    fulfillment: {
      title: 'Private Fulfillment Contact',
      subtitle: 'Set private Telegram/email unlocked only by the settled winning bidder.',
    },
  };

  return (
    <SidebarProvider>
      {txModal}

      {/* Create Club Modal */}
      <Dialog open={createClubOpen} onOpenChange={setCreateClubOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4" />
              Create Collector Club
            </DialogTitle>
            <DialogDescription>
              Buyers lock a refundable SOL entry deposit in their Membership PDA before bidding in club-gated auctions.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateGroup} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="club-id-input">Group ID (numeric)</Label>
              <Input
                id="club-id-input"
                value={groupIdInput}
                onChange={(e) => setGroupIdInput(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="club-deposit-input">Refundable Entry Deposit (SOL)</Label>
              <Input
                id="club-deposit-input"
                value={entryDepositSol}
                onChange={(e) => setEntryDepositSol(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateClubOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isBusy}>
                <Lock className="h-4 w-4" />
                Create Club (Sign IX-01)
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Create Auction Modal */}
      <Dialog open={createAuctionOpen} onOpenChange={setCreateAuctionOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Gavel className="h-4 w-4" />
              Create Auction Container
            </DialogTitle>
            <DialogDescription>
              Each auction groups one or more independent physical collectibles.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateAuction} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="auction-id-input">Auction ID (numeric)</Label>
              <Input
                id="auction-id-input"
                value={auctionIdInput}
                onChange={(e) => setAuctionIdInput(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label>Visibility</Label>
              <Select
                value={String(visibility)}
                onValueChange={(v) => setVisibility(Number(v) as Visibility)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={String(Visibility.Public)}>
                    Public (Anyone can bid)
                  </SelectItem>
                  <SelectItem value={String(Visibility.GroupGated)}>
                    Club-Gated (Requires refundable club deposit)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            {visibility === Visibility.GroupGated ? (
              <div className="space-y-1.5">
                <Label>Select Your Collector Club</Label>
                <SearchSelect
                  options={clubOptions}
                  value={selectedGroupAddr}
                  onChange={setSelectedGroupAddr}
                  placeholder="Search & pick a collector club..."
                  searchPlaceholder="Search by Club ID or address..."
                  emptyMessage="No clubs created yet. Create a Club first."
                />
              </div>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateAuctionOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isBusy}>
                <Plus className="h-4 w-4" />
                Create Auction (Sign IX-04)
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Authentic shadcn Sidebar */}
      <Sidebar
        collapsible="icon"
        className="top-14 h-[calc(100svh-3.5rem)] border-r border-sidebar-border"
      >
        <SidebarHeader className="border-b border-sidebar-border px-3 py-3">
          <div className="flex items-center justify-between gap-2 group-data-[collapsible=icon]:justify-center">
            <div className="min-w-0 group-data-[collapsible=icon]:hidden">
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Seller Studio
              </p>
              <p className="truncate text-sm font-semibold text-sidebar-foreground">
                {shortenAddress(walletAddr, 5)}
              </p>
            </div>
            <Badge
              variant="outline"
              className="group-data-[collapsible=icon]:hidden"
            >
              Seller
            </Badge>
          </div>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Workspace</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.key;
                  return (
                    <SidebarMenuItem key={item.key}>
                      <SidebarMenuButton
                        isActive={active}
                        tooltip={item.label}
                        onClick={() => setSection(item.key)}
                      >
                        <Icon />
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                      {item.badge !== undefined ? (
                        <SidebarMenuBadge>{item.badge}</SidebarMenuBadge>
                      ) : null}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="border-t border-sidebar-border p-3 group-data-[collapsible=icon]:hidden">
          <div className="rounded-lg border border-border bg-background/50 p-3 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Quick Flow</p>
            <p className="mt-1 leading-relaxed">
              1. Club (optional) → 2. Auction → 3. Pin Photos + Asset on-chain.
            </p>
          </div>
        </SidebarFooter>
      </Sidebar>

      {/* Studio Workspace Panel */}
      <SidebarInset className="min-w-0 bg-background">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-5" />
            <div>
              <h1 className="text-base font-semibold text-foreground sm:text-lg">
                {sectionMeta[section].title}
              </h1>
              <p className="hidden text-xs text-muted-foreground sm:block">
                {sectionMeta[section].subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void mutate()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Button>
            {section === 'clubs' ? (
              <Button size="sm" onClick={() => setCreateClubOpen(true)}>
                <Plus className="h-4 w-4" />
                Create Club
              </Button>
            ) : section === 'auctions' ? (
              <Button size="sm" onClick={() => setCreateAuctionOpen(true)}>
                <Plus className="h-4 w-4" />
                Create Auction
              </Button>
            ) : section !== 'add-asset' ? (
              <Button size="sm" onClick={() => setSection('add-asset')}>
                <Plus className="h-4 w-4" />
                List Collectible
              </Button>
            ) : null}
          </div>
        </header>

        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
          {/* SECTION 1: OVERVIEW */}
          {section === 'overview' ? (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Card size="sm">
                  <CardHeader className="pb-1">
                    <CardDescription className="flex items-center justify-between text-xs">
                      <span>Collector Clubs</span>
                      <Lock className="h-3.5 w-3.5" />
                    </CardDescription>
                    <CardTitle className="text-2xl font-bold">
                      {myGroups.length}
                    </CardTitle>
                  </CardHeader>
                </Card>

                <Card size="sm">
                  <CardHeader className="pb-1">
                    <CardDescription className="flex items-center justify-between text-xs">
                      <span>Auctions</span>
                      <Gavel className="h-3.5 w-3.5" />
                    </CardDescription>
                    <CardTitle className="text-2xl font-bold">
                      {myAuctions.length}
                    </CardTitle>
                  </CardHeader>
                </Card>

                <Card size="sm">
                  <CardHeader className="pb-1">
                    <CardDescription className="flex items-center justify-between text-xs">
                      <span>Listed Collectibles</span>
                      <Package className="h-3.5 w-3.5" />
                    </CardDescription>
                    <CardTitle className="text-2xl font-bold">
                      {myAssets.length}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 text-xs text-muted-foreground">
                    {openAssetsCount} open · {settledAssetsCount} settled
                  </CardContent>
                </Card>

                <Card size="sm">
                  <CardHeader className="pb-1">
                    <CardDescription className="flex items-center justify-between text-xs">
                      <span>Escrowed Bid Volume</span>
                      <Coins className="h-3.5 w-3.5" />
                    </CardDescription>
                    <CardTitle className="text-2xl font-bold">
                      {formatSol(totalEscrowedVolume)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0 text-xs text-muted-foreground">
                    {reclaimableAssets.length} ready to reclaim rent
                  </CardContent>
                </Card>
              </div>

              {/* Analytics Row */}
              <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="text-base">
                      Collectible Bid &amp; Refund Activity (SOL)
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Current highest/starting SOL vs pending unclaimed bidder refunds across your assets
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {overviewChartData.length === 0 ? (
                      <div className="flex h-52 items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                        List collectibles to track per-asset SOL volume and refunds.
                      </div>
                    ) : (
                      <ChartContainer config={studioChartConfig} className="h-56 w-full">
                        <BarChart
                          data={overviewChartData}
                          margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                        >
                          <CartesianGrid vertical={false} strokeDasharray="3 3" />
                          <XAxis
                            dataKey="label"
                            tickLine={false}
                            axisLine={false}
                            fontSize={11}
                          />
                          <YAxis tickLine={false} axisLine={false} fontSize={11} />
                          <ChartTooltip content={<ChartTooltipContent />} />
                          <Bar
                            dataKey="bidSol"
                            fill="var(--color-bidSol)"
                            radius={[4, 4, 0, 0]}
                          />
                          <Bar
                            dataKey="refundsSol"
                            fill="var(--color-refundsSol)"
                            radius={[4, 4, 0, 0]}
                          />
                        </BarChart>
                      </ChartContainer>
                    )}
                  </CardContent>
                </Card>

                <Card className="flex flex-col justify-between">
                  <CardHeader>
                    <CardTitle className="text-base">Inventory Health</CardTitle>
                    <CardDescription className="text-xs">
                      Settlement progress &amp; storage rent readiness
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Open Listings</span>
                        <span className="font-medium">
                          {openAssetsCount} / {myAssets.length}
                        </span>
                      </div>
                      <Progress
                        value={
                          myAssets.length
                            ? (openAssetsCount / myAssets.length) * 100
                            : 0
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-muted-foreground">Settled Items</span>
                        <span className="font-medium">
                          {settledAssetsCount} / {myAssets.length}
                        </span>
                      </div>
                      <Progress
                        value={
                          myAssets.length
                            ? (settledAssetsCount / myAssets.length) * 100
                            : 0
                        }
                      />
                    </div>
                    <div className="rounded-lg border border-border bg-background/60 p-3 text-xs">
                      <p className="text-muted-foreground">Pending Outbid Refunds</p>
                      <p className="mt-0.5 text-sm font-semibold text-amber-300">
                        {formatSol(totalPendingRefunds)}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {reclaimableAssets.length} settled item(s) eligible for rent reclamation.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Quick Actions */}
              <div className="grid gap-4 md:grid-cols-3">
                <Card>
                  <CardHeader>
                    <Badge variant="secondary" className="w-fit">
                      Step 1 · Optional
                    </Badge>
                    <CardTitle className="mt-2 text-base">
                      Create Collector Club
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Require bidders to lock a refundable SOL entry deposit.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 justify-between"
                      onClick={() => setSection('clubs')}
                    >
                      <span>View Clubs</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" onClick={() => setCreateClubOpen(true)}>
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <Badge variant="outline" className="w-fit">
                      Step 2
                    </Badge>
                    <CardTitle className="mt-2 text-base">
                      Create Auction
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Create a Public or Club-Gated container for assets.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 justify-between"
                      onClick={() => setSection('auctions')}
                    >
                      <span>View Auctions</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" onClick={() => setCreateAuctionOpen(true)}>
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <Badge variant="outline" className="w-fit">
                      Step 3
                    </Badge>
                    <CardTitle className="mt-2 text-base">
                      List Collectible Asset
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Upload photos to IPFS and register SHA-256 hash on-chain.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Button
                      size="sm"
                      className="w-full justify-between"
                      onClick={() => setSection('add-asset')}
                    >
                      <span>Upload &amp; List</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </CardContent>
                </Card>
              </div>
            </div>
          ) : null}

          {/* SECTION 2: COLLECTOR CLUBS */}
          {section === 'clubs' ? (
            <div className="space-y-4">
              {myGroups.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Lock />
                    </EmptyMedia>
                    <EmptyTitle>No collector clubs yet</EmptyTitle>
                    <EmptyDescription>
                      Create a deposit-gated club or skip straight to Public Auctions.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button onClick={() => setCreateClubOpen(true)}>
                      <Plus className="h-4 w-4" />
                      Create Collector Club
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {myGroups.map((g) => {
                    const members = memberCountByGroup.get(g.address) ?? 0;
                    return (
                      <Card key={g.address} className="justify-between">
                        <CardHeader className="pb-2">
                          <div className="flex items-center justify-between">
                            <Badge variant="secondary">
                              <Lock className="h-3 w-3" /> Club #{g.data.groupId.toString()}
                            </Badge>
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Users className="h-3.5 w-3.5" />
                              {members}
                            </span>
                          </div>
                          <CardTitle className="mt-2 text-lg">
                            {formatSol(g.data.entryDeposit)} deposit
                          </CardTitle>
                          <CardDescription className="text-xs">
                            PDA: {shortenAddress(g.address, 6)}
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="flex gap-2">
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="flex-1"
                          >
                            <Link href={`/groups/${g.address}`}>
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open
                            </Link>
                          </Button>
                          <Button
                            size="sm"
                            className="flex-1"
                            onClick={() => {
                              setVisibility(Visibility.GroupGated);
                              setSelectedGroupAddr(g.address);
                              setCreateAuctionOpen(true);
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Auction
                          </Button>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* SECTION 3: AUCTIONS (COMPACT + MODAL CREATE) */}
          {section === 'auctions' ? (
            <div className="space-y-4">
              {myAuctions.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Gavel />
                    </EmptyMedia>
                    <EmptyTitle>No auction containers created yet</EmptyTitle>
                    <EmptyDescription>
                      Click &ldquo;Create Auction&rdquo; to launch a Public or Club-Gated auction container.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button onClick={() => setCreateAuctionOpen(true)}>
                      <Plus className="h-4 w-4" />
                      Create Auction
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between pb-3">
                    <div>
                      <CardTitle className="text-base">
                        Your Auctions ({myAuctions.length})
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Open an auction to inspect its collectibles or add new items directly.
                      </CardDescription>
                    </div>
                    <Button size="sm" onClick={() => setCreateAuctionOpen(true)}>
                      <Plus className="h-4 w-4" />
                      Create Auction
                    </Button>
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Auction</TableHead>
                          <TableHead>Visibility</TableHead>
                          <TableHead>Linked Club</TableHead>
                          <TableHead>Items</TableHead>
                          <TableHead>Address</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {myAuctions.map((a) => {
                          const isGated =
                            a.data.visibility === Visibility.GroupGated;
                          const linkedClub =
                            isGated && isSome(a.data.group)
                              ? groupByAddr.get(a.data.group.value)
                              : undefined;
                          const assetCount = assetCountByAuction.get(a.address) ?? 0;

                          return (
                            <TableRow key={a.address}>
                              <TableCell className="font-semibold">
                                Auction #{a.data.auctionId.toString()}
                              </TableCell>
                              <TableCell>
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
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {linkedClub
                                  ? `Club #${linkedClub.data.groupId.toString()}`
                                  : '—'}
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline">
                                  {assetCount} {assetCount === 1 ? 'item' : 'items'}
                                </Badge>
                              </TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {shortenAddress(a.address, 5)}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex justify-end gap-2">
                                  <Button asChild variant="outline" size="xs">
                                    <Link href={`/auctions/${a.address}`}>
                                      <ExternalLink className="h-3 w-3" />
                                      View
                                    </Link>
                                  </Button>
                                  <Button
                                    size="xs"
                                    onClick={() => {
                                      setSelectedAuctionAddr(a.address);
                                      setSection('add-asset');
                                    }}
                                  >
                                    <Plus className="h-3 w-3" />
                                    Add Item
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}
            </div>
          ) : null}

          {/* SECTION 4: ADD COLLECTIBLE ASSET */}
          {section === 'add-asset' ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">
                  Add Physical Collectible Asset (IPFS + SHA-256 + On-Chain)
                </CardTitle>
                <CardDescription className="text-xs">
                  Select one of your auctions, enter auction terms &amp; collectible metadata, and pin photos to Pinata IPFS.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleAddAsset} className="space-y-6">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label>Target Auction</Label>
                        <button
                          type="button"
                          onClick={() => setCreateAuctionOpen(true)}
                          className="text-xs text-muted-foreground underline hover:text-foreground"
                        >
                          + New Auction
                        </button>
                      </div>
                      <SearchSelect
                        options={auctionOptions}
                        value={selectedAuctionAddr}
                        onChange={setSelectedAuctionAddr}
                        placeholder="Select target auction..."
                        searchPlaceholder="Search by auction ID, visibility, or address..."
                        emptyMessage="No auctions found. Click + New Auction above."
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="asset-id-input">
                        Asset ID (unique within auction)
                      </Label>
                      <Input
                        id="asset-id-input"
                        value={assetIdInput}
                        onChange={(e) => setAssetIdInput(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-4 rounded-xl border border-border bg-background/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Pricing &amp; Schedule
                      </p>
                      <span className="text-xs text-muted-foreground">
                        Est. end: {estimatedEndDate.toLocaleString()}
                      </span>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="space-y-1.5">
                        <Label htmlFor="starting-price">Starting Price (SOL)</Label>
                        <Input
                          id="starting-price"
                          value={startingPriceSol}
                          onChange={(e) => setStartingPriceSol(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="min-inc">Min Bid Increment (SOL)</Label>
                        <Input
                          id="min-inc"
                          value={minIncrementSol}
                          onChange={(e) => setMinIncrementSol(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="start-offset">Starts in (min)</Label>
                        <Input
                          id="start-offset"
                          type="number"
                          min={1}
                          value={startOffsetMin}
                          onChange={(e) => setStartOffsetMin(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="duration-min">Duration (min)</Label>
                        <Input
                          id="duration-min"
                          type="number"
                          min={1}
                          value={durationMin}
                          onChange={(e) => setDurationMin(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                    {durationMinutesNum > 43_200 ? (
                      <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-200">
                        <AlertTriangle className="h-4 w-4 text-amber-400" />
                        <AlertDescription>
                          Long-duration notice: this listing runs over 30 days. Bidders
                          cannot withdraw leading bids before expiry.
                        </AlertDescription>
                      </Alert>
                    ) : null}
                  </div>

                  <div className="space-y-4 rounded-xl border border-border bg-background/60 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Collectible Metadata (Pinata IPFS + SHA-256)
                    </p>
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="item-title">Collectible Title</Label>
                        <Input
                          id="item-title"
                          placeholder="1999 PSA 9 Charizard Holo"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Condition &amp; Category</Label>
                        <div className="grid grid-cols-2 gap-2">
                          <Select value={condition} onValueChange={setCondition}>
                            <SelectTrigger className="w-full">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Mint">Mint</SelectItem>
                              <SelectItem value="Near Mint">Near Mint</SelectItem>
                              <SelectItem value="Excellent">Excellent</SelectItem>
                              <SelectItem value="Good">Good</SelectItem>
                              <SelectItem value="Played">Played</SelectItem>
                              <SelectItem value="Used">Used</SelectItem>
                            </SelectContent>
                          </Select>
                          <Input
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                            placeholder="Category"
                            required
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="shipping-region">
                          Shipping Region (Public IPFS)
                        </Label>
                        <Input
                          id="shipping-region"
                          value={shippingRegion}
                          onChange={(e) => setShippingRegion(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="private-contact">
                          Private Seller Contact (Postgres — Winner Only)
                        </Label>
                        <Input
                          id="private-contact"
                          placeholder="Telegram @handle or email (never stored on IPFS)"
                          value={privateContact}
                          onChange={(e) => setPrivateContact(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5 md:col-span-2">
                        <Label htmlFor="item-desc">Description (Public IPFS)</Label>
                        <Textarea
                          id="item-desc"
                          rows={3}
                          placeholder="Describe grading, serial numbers, defects, and shipping terms..."
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          required
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <Label>Collectible Photos (1–6 images, max 5MB each)</Label>
                    <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-border bg-background/60 px-4 py-6 text-center transition hover:border-foreground/40 hover:bg-muted/30">
                      <Upload className="h-5 w-5 text-muted-foreground" />
                      <span className="mt-2 text-sm font-medium text-foreground">
                        Click to choose collectible photos
                      </span>
                      <span className="mt-0.5 text-xs text-muted-foreground">
                        PNG, JPEG, WebP, or GIF · up to 6 photos
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        multiple
                        onChange={(e) => {
                          handleAppendFiles(e.target.files);
                          e.currentTarget.value = '';
                        }}
                        className="sr-only"
                      />
                    </label>

                    {filePreviews.length > 0 ? (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6">
                        {filePreviews.map((p, idx) => (
                          <div
                            key={`${p.name}-${idx}`}
                            className="group relative overflow-hidden rounded-lg border border-border bg-background"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={p.url}
                              alt={p.name}
                              className="aspect-square w-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveFile(idx)}
                              title="Remove image"
                              className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-white hover:bg-destructive"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                            <div className="truncate px-1.5 py-1 text-[10px] text-muted-foreground">
                              {p.sizeKb} KB · {p.name}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <Button
                    type="submit"
                    disabled={isBusy || isUploading}
                    className="w-full"
                    size="lg"
                  >
                    <Upload className="h-4 w-4" />
                    {isUploading
                      ? 'Pinning photos & metadata to IPFS...'
                      : 'Upload to IPFS & List Asset (Sign IX-05)'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {/* SECTION 5: LISTED ASSETS */}
          {section === 'assets' ? (
            <div className="space-y-4">
              <Card size="sm">
                <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={assetSearch}
                      onChange={(e) => setAssetSearch(e.target.value)}
                      placeholder="Search your assets by title, category, ID, or address..."
                      className="pl-9"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['all', 'All'],
                        ['open', 'Open'],
                        ['settled', 'Settled'],
                        ['reclaimable', 'Reclaimable Rent'],
                      ] as const
                    ).map(([key, label]) => (
                      <Button
                        key={key}
                        size="sm"
                        variant={assetFilter === key ? 'default' : 'outline'}
                        onClick={() => setAssetFilter(key)}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {filteredMyAssets.length === 0 ? (
                <Empty className="border">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Package />
                    </EmptyMedia>
                    <EmptyTitle>No listed collectibles match this view</EmptyTitle>
                    <EmptyDescription>
                      List a collectible in one of your auctions or clear your search filter.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button size="sm" onClick={() => setSection('add-asset')}>
                      <Plus className="h-4 w-4" />
                      List Collectible
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {filteredMyAssets.map((item) => {
                    const metaEntry = assetMetaMap[item.address];
                    const meta = metaEntry?.metadata;
                    const thumb = meta?.photos[0];
                    const hasBids = isSome(item.data.highestBidder);
                    const settled = item.data.status === AssetStatus.Settled;
                    const pendingRefunds = item.data.totalRefundable;
                    const parentAuction = auctionByAddr.get(item.data.auction);

                    return (
                      <Card key={item.address} className="justify-between">
                        <CardContent className="flex items-start gap-3.5 pt-1">
                          {thumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumb}
                              alt={meta?.title ?? 'Collectible'}
                              className="h-16 w-16 shrink-0 rounded-xl border border-border object-cover"
                            />
                          ) : (
                            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground">
                              <ImageIcon className="h-5 w-5" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <Link
                                href={`/assets/${item.address}`}
                                className="truncate font-semibold text-foreground hover:text-muted-foreground"
                              >
                                {meta?.title ?? `Asset #${item.data.assetId.toString()}`}
                              </Link>
                              <Badge
                                variant={settled ? 'secondary' : 'outline'}
                                className={cn(
                                  !settled &&
                                    'border-neutral-400/50 bg-neutral-100/10 text-foreground',
                                )}
                              >
                                {settled ? 'Settled' : 'Open'}
                              </Badge>
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Asset #{item.data.assetId.toString()}
                              {parentAuction
                                ? ` · Auction #${parentAuction.data.auctionId.toString()}`
                                : ''}
                              {meta?.category ? ` · ${meta.category}` : ''}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                              <span className="text-muted-foreground">
                                {hasBids ? 'Highest Bid:' : 'Starting:'}{' '}
                                <strong className="text-foreground">
                                  {formatSol(
                                    hasBids
                                      ? item.data.highestBid
                                      : item.data.startingPrice,
                                  )}
                                </strong>
                              </span>
                              <span className="text-muted-foreground">
                                Refunds:{' '}
                                <strong className="text-amber-300">
                                  {formatSol(pendingRefunds)}
                                </strong>
                              </span>
                            </div>
                          </div>
                        </CardContent>

                        <CardContent className="flex flex-wrap gap-2 border-t border-border pt-3">
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="flex-1"
                          >
                            <Link href={`/assets/${item.address}`}>Open</Link>
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setContactAssetAddr(item.address);
                              setSection('fulfillment');
                            }}
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Contact
                          </Button>
                          {!settled && !hasBids ? (
                            <Button
                              variant="destructive"
                              size="sm"
                              disabled={isBusy}
                              onClick={() =>
                                handleRemoveAsset(item.data.auction, item.address)
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remove
                            </Button>
                          ) : null}
                          {settled && pendingRefunds === 0n ? (
                            <Button
                              size="sm"
                              disabled={isBusy}
                              onClick={() =>
                                handleCloseSettledAsset(
                                  item.data.auction,
                                  item.address,
                                )
                              }
                            >
                              Reclaim Rent
                            </Button>
                          ) : null}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* SECTION 6: PRIVATE FULFILLMENT CONTACT */}
          {section === 'fulfillment' ? (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">
                    Update Private Fulfillment Contact
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Set or update the private Telegram handle or email unlocked only
                    by the settled winner (stored in Postgres, signed free).
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {myAssets.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      List a collectible asset first to configure its private winner contact.
                    </p>
                  ) : (
                    <form onSubmit={handleSaveAssetContact} className="space-y-4">
                      <div className="space-y-1.5">
                        <Label>Select Collectible Asset</Label>
                        <SearchSelect
                          options={assetOptions}
                          value={contactAssetAddr}
                          onChange={setContactAssetAddr}
                          placeholder="Choose an asset by photo & title..."
                          searchPlaceholder="Search assets by title, category, ID, or address..."
                          emptyMessage="No matching assets found."
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="edit-contact-channel">
                          Private Telegram Handle or Email
                        </Label>
                        <Input
                          id="edit-contact-channel"
                          placeholder="@collector_handle or seller@example.com"
                          value={editContactChannel}
                          onChange={(e) => setEditContactChannel(e.target.value)}
                          required
                        />
                      </div>

                      <Button type="submit" disabled={isSigning}>
                        <ShieldCheck className="h-4 w-4" />
                        {isSigning
                          ? 'Signing Challenge...'
                          : 'Save Private Contact (Free Sign)'}
                      </Button>
                    </form>
                  )}
                </CardContent>
              </Card>

              <Card className="h-fit">
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Selected Item Preview
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {selectedContactAsset ? (
                    (() => {
                      const metaEntry = assetMetaMap[selectedContactAsset.address];
                      const meta = metaEntry?.metadata;
                      const thumb = meta?.photos[0];
                      const settled =
                        selectedContactAsset.data.status === AssetStatus.Settled;
                      const hasBid = isSome(
                        selectedContactAsset.data.highestBidder,
                      );
                      return (
                        <div className="space-y-3">
                          <div className="aspect-video overflow-hidden rounded-lg border border-border bg-background">
                            {thumb ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={thumb}
                                alt={meta?.title ?? 'Selected asset'}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                                No preview image
                              </div>
                            )}
                          </div>
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate font-semibold text-foreground">
                                {meta?.title ??
                                  `Asset #${selectedContactAsset.data.assetId.toString()}`}
                              </p>
                              <Badge variant={settled ? 'secondary' : 'outline'}>
                                {settled ? 'Settled' : 'Open'}
                              </Badge>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              Asset #{selectedContactAsset.data.assetId.toString()} ·{' '}
                              {hasBid
                                ? `Top ${formatSol(selectedContactAsset.data.highestBid)}`
                                : `Start ${formatSol(selectedContactAsset.data.startingPrice)}`}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              PDA: {shortenAddress(selectedContactAsset.address, 6)}
                            </p>
                          </div>
                          <Button
                            asChild
                            variant="outline"
                            size="sm"
                            className="w-full"
                          >
                            <Link href={`/assets/${selectedContactAsset.address}`}>
                              Open Listing Page
                            </Link>
                          </Button>
                        </div>
                      );
                    })()
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Pick an asset from the searchable selector to verify its
                      photo, title, and current status before saving contact info.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
