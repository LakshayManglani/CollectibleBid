import { NextResponse } from 'next/server';
import { address } from '@solana/kit';
import { z } from 'zod';
import { consumeValidNonceAndVerify } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const UpdateProfileSchema = z.object({
  walletAddress: z.string().min(32).max(64),
  displayName: z.string().trim().min(2).max(40),
  nonce: z.string().min(16),
  signatureBase64: z.string().min(32),
});

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const wallet = searchParams.get('wallet');
    if (!wallet) {
      return NextResponse.json({ error: 'wallet query param required' }, { status: 400 });
    }
    address(wallet);
    const profile = await prisma.userProfile.findUnique({
      where: { walletAddress: wallet },
    });
    return NextResponse.json({ profile });
  } catch {
    return NextResponse.json({ error: 'Failed to load profile' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid profile payload' }, { status: 400 });
    }

    address(parsed.data.walletAddress);
    const auth = await consumeValidNonceAndVerify({
      action: 'update-profile',
      walletAddress: parsed.data.walletAddress,
      nonce: parsed.data.nonce,
      signatureBase64: parsed.data.signatureBase64,
    });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const profile = await prisma.userProfile.upsert({
      where: { walletAddress: parsed.data.walletAddress },
      create: {
        walletAddress: parsed.data.walletAddress,
        displayName: parsed.data.displayName,
      },
      update: { displayName: parsed.data.displayName },
    });

    return NextResponse.json({ profile });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save profile' },
      { status: 500 },
    );
  }
}
