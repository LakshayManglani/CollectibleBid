import crypto from 'node:crypto';
import {
  address,
  createSolanaRpc,
  getAddressEncoder,
} from '@solana/kit';
import {
  fetchMaybeAsset,
  fetchMaybeAuction,
} from '@auction/sdk';
import { prisma } from './prisma';

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function buildFulfillmentMessage(params: {
  action: 'save-contact' | 'unlock-fulfillment' | 'update-profile';
  walletAddress: string;
  assetPda?: string;
  nonce: string;
}): string {
  const lines = [
    'Seller-Controlled Auction Protocol',
    `Action: ${params.action}`,
    `Wallet: ${params.walletAddress}`,
  ];
  if (params.assetPda) {
    lines.push(`Asset: ${params.assetPda}`);
  }
  lines.push(`Nonce: ${params.nonce}`);
  return lines.join('\n');
}

export function verifyEd25519Signature(params: {
  walletAddress: string;
  message: string;
  signatureBase64: string;
}): boolean {
  try {
    const rawPubkey = Buffer.from(
      getAddressEncoder().encode(address(params.walletAddress)),
    );
    if (rawPubkey.length !== 32) return false;

    const spkiKey = crypto.createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, rawPubkey]),
      format: 'der',
      type: 'spki',
    });

    const sigBytes = Buffer.from(params.signatureBase64, 'base64');
    if (sigBytes.length !== 64) return false;

    return crypto.verify(
      null,
      Buffer.from(params.message, 'utf8'),
      spkiKey,
      sigBytes,
    );
  } catch {
    return false;
  }
}

export async function consumeValidNonceAndVerify(params: {
  action: 'save-contact' | 'unlock-fulfillment' | 'update-profile';
  walletAddress: string;
  assetPda?: string;
  nonce: string;
  signatureBase64: string;
}): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const record = await prisma.authNonce.findUnique({
    where: { nonce: params.nonce },
  });

  if (!record || record.walletAddress !== params.walletAddress) {
    return { ok: false, error: 'Invalid authentication nonce.', status: 401 };
  }
  if (record.usedAt !== null) {
    return { ok: false, error: 'Authentication nonce already used.', status: 401 };
  }
  if (record.expiresAt.getTime() < Date.now()) {
    return { ok: false, error: 'Authentication nonce expired.', status: 401 };
  }

  const message = buildFulfillmentMessage({
    action: params.action,
    walletAddress: params.walletAddress,
    assetPda: params.assetPda,
    nonce: params.nonce,
  });

  const validSig = verifyEd25519Signature({
    walletAddress: params.walletAddress,
    message,
    signatureBase64: params.signatureBase64,
  });
  if (!validSig) {
    return { ok: false, error: 'Invalid wallet signature.', status: 401 };
  }

  const claimed = await prisma.authNonce.updateMany({
    where: { id: record.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (claimed.count !== 1) {
    return { ok: false, error: 'Nonce replay detected.', status: 401 };
  }

  return { ok: true };
}

export async function fetchOnChainAssetAndAuction(assetPda: string) {
  const rpcUrl =
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? 'http://127.0.0.1:8899';
  const rpc = createSolanaRpc(rpcUrl);
  const assetAcc = await fetchMaybeAsset(rpc, address(assetPda));
  if (!assetAcc.exists) {
    return null;
  }
  const auctionAcc = await fetchMaybeAuction(rpc, assetAcc.data.auction);
  if (!auctionAcc.exists) {
    return null;
  }
  return { asset: assetAcc.data, auction: auctionAcc.data };
}
