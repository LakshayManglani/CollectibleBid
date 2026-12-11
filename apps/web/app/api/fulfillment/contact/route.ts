import { NextResponse } from 'next/server';
import { address } from '@solana/kit';
import { z } from 'zod';
import {
  consumeValidNonceAndVerify,
  fetchOnChainAssetAndAuction,
} from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const SaveContactSchema = z.object({
  assetPda: z.string().min(32).max(64),
  sellerWallet: z.string().min(32).max(64),
  contactChannel: z.string().trim().min(3).max(200),
  nonce: z.string().min(16),
  signatureBase64: z.string().min(32),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = SaveContactSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid contact payload.' }, { status: 400 });
    }

    address(parsed.data.assetPda);
    address(parsed.data.sellerWallet);

    const auth = await consumeValidNonceAndVerify({
      action: 'save-contact',
      walletAddress: parsed.data.sellerWallet,
      assetPda: parsed.data.assetPda,
      nonce: parsed.data.nonce,
      signatureBase64: parsed.data.signatureBase64,
    });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const onChain = await fetchOnChainAssetAndAuction(parsed.data.assetPda);
    if (!onChain) {
      return NextResponse.json(
        { error: 'Asset not found on-chain yet.' },
        { status: 404 },
      );
    }
    if (onChain.auction.seller !== parsed.data.sellerWallet) {
      return NextResponse.json(
        { error: 'Only the on-chain auction seller can set listing contact.' },
        { status: 403 },
      );
    }

    const saved = await prisma.privateListingContact.upsert({
      where: { assetPda: parsed.data.assetPda },
      create: {
        assetPda: parsed.data.assetPda,
        sellerWallet: parsed.data.sellerWallet,
        contactChannel: parsed.data.contactChannel,
      },
      update: {
        contactChannel: parsed.data.contactChannel,
      },
    });

    return NextResponse.json({ ok: true, id: saved.id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save contact.' },
      { status: 500 },
    );
  }
}
