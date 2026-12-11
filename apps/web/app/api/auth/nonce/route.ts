import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { address } from '@solana/kit';
import { z } from 'zod';
import { buildFulfillmentMessage } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const NonceRequestSchema = z.object({
  walletAddress: z.string().min(32).max(64),
  action: z.enum(['save-contact', 'unlock-fulfillment', 'update-profile']),
  assetPda: z.string().min(32).max(64).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = NonceRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid nonce request.' },
        { status: 400 },
      );
    }

    // Validate base58 Solana addresses.
    address(parsed.data.walletAddress);
    if (parsed.data.assetPda) {
      address(parsed.data.assetPda);
    }

    const nonce = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await prisma.authNonce.create({
      data: {
        nonce,
        walletAddress: parsed.data.walletAddress,
        expiresAt,
      },
    });

    const message = buildFulfillmentMessage({
      action: parsed.data.action,
      walletAddress: parsed.data.walletAddress,
      assetPda: parsed.data.assetPda,
      nonce,
    });

    return NextResponse.json({ nonce, message, expiresAt });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to issue nonce.' },
      { status: 500 },
    );
  }
}
