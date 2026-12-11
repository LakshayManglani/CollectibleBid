import { NextResponse } from 'next/server';
import { address, isSome } from '@solana/kit';
import { AssetStatus } from '@auction/sdk';
import { z } from 'zod';
import {
  consumeValidNonceAndVerify,
  fetchOnChainAssetAndAuction,
} from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const UnlockSchema = z.object({
  assetPda: z.string().min(32).max(64),
  walletAddress: z.string().min(32).max(64),
  nonce: z.string().min(16),
  signatureBase64: z.string().min(32),
  shipping: z
    .object({
      shippingName: z.string().trim().min(2).max(120),
      shippingAddress: z.string().trim().min(5).max(500),
      notes: z.string().trim().max(300).optional(),
    })
    .optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = UnlockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid unlock request.' }, { status: 400 });
    }

    address(parsed.data.assetPda);
    address(parsed.data.walletAddress);

    const auth = await consumeValidNonceAndVerify({
      action: 'unlock-fulfillment',
      walletAddress: parsed.data.walletAddress,
      assetPda: parsed.data.assetPda,
      nonce: parsed.data.nonce,
      signatureBase64: parsed.data.signatureBase64,
    });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const onChain = await fetchOnChainAssetAndAuction(parsed.data.assetPda);
    if (!onChain) {
      return NextResponse.json({ error: 'Asset not found on-chain.' }, { status: 404 });
    }

    if (onChain.asset.status !== AssetStatus.Settled) {
      return NextResponse.json(
        { error: 'Asset must be settled before unlocking fulfillment info.' },
        { status: 400 },
      );
    }

    const winnerAddr = isSome(onChain.asset.winner) ? onChain.asset.winner.value : null;
    const isWinner = winnerAddr === parsed.data.walletAddress;
    const isSeller = onChain.auction.seller === parsed.data.walletAddress;

    if (!isWinner && !isSeller) {
      return NextResponse.json(
        { error: 'Only the settled winner or seller can unlock fulfillment details.' },
        { status: 403 },
      );
    }

    if (isWinner && parsed.data.shipping) {
      await prisma.fulfillmentShipping.upsert({
        where: { assetPda: parsed.data.assetPda },
        create: {
          assetPda: parsed.data.assetPda,
          winnerWallet: parsed.data.walletAddress,
          shippingName: parsed.data.shipping.shippingName,
          shippingAddress: parsed.data.shipping.shippingAddress,
          notes: parsed.data.shipping.notes,
        },
        update: {
          shippingName: parsed.data.shipping.shippingName,
          shippingAddress: parsed.data.shipping.shippingAddress,
          notes: parsed.data.shipping.notes,
        },
      });
    }

    const [sellerContact, shipping] = await Promise.all([
      prisma.privateListingContact.findUnique({
        where: { assetPda: parsed.data.assetPda },
        select: { contactChannel: true, sellerWallet: true },
      }),
      prisma.fulfillmentShipping.findUnique({
        where: { assetPda: parsed.data.assetPda },
        select: {
          shippingName: true,
          shippingAddress: true,
          notes: true,
          winnerWallet: true,
          updatedAt: true,
        },
      }),
    ]);

    return NextResponse.json({
      role: isWinner ? 'winner' : 'seller',
      sellerContact: sellerContact?.contactChannel ?? null,
      shipping,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to unlock fulfillment.' },
      { status: 500 },
    );
  }
}
