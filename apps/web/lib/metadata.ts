import { z } from 'zod';
import { bytesToHex, computeSha256Bytes } from '@auction/sdk';

export const CollectibleMetadataSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(5).max(2000),
  photos: z.array(z.string().trim().min(1)).min(1).max(6),
  condition: z.enum(['Mint', 'Near Mint', 'Excellent', 'Good', 'Played', 'Used']),
  category: z.string().trim().min(2).max(60),
  shippingRegion: z.string().trim().min(2).max(100),
});

export type CollectibleMetadata = z.infer<typeof CollectibleMetadataSchema>;

const SAFE_CID_REGEX = /^[a-zA-Z0-9]+$/;

export function getPinataGateway(): string {
  const raw = (
    process.env.NEXT_PUBLIC_PINATA_GATEWAY ?? 'https://gateway.pinata.cloud'
  )
    .trim()
    .replace(/\/+$/, '');
  if (!raw) return 'https://gateway.pinata.cloud';
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
}

/** Validates an untrusted URI against the ipfs:// or configured HTTPS allowlist. */
export function resolveSafeUri(uri: string): string | null {
  const trimmed = uri.trim();
  if (trimmed.startsWith('ipfs://')) {
    const cidAndPath = trimmed.slice('ipfs://'.length);
    const [cid, ...rest] = cidAndPath.split('/');
    if (!cid || !SAFE_CID_REGEX.test(cid)) {
      return null;
    }
    if (rest.some((seg) => seg === '..' || seg.includes('\\'))) {
      return null;
    }
    const suffix = rest.length > 0 ? `/${rest.map(encodeURIComponent).join('/')}` : '';
    return `${getPinataGateway()}/ipfs/${cid}${suffix}`;
  }

  try {
    const parsed = new URL(trimmed);
    const gatewayOrigin = new URL(getPinataGateway()).origin;
    if (parsed.protocol === 'https:' && parsed.origin === gatewayOrigin) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchAndVerifyMetadata(
  descriptionUri: string,
  expectedHashBytes: ArrayLike<number>,
): Promise<{
  metadata: CollectibleMetadata | null;
  verified: boolean;
  error?: string;
}> {
  const safeUrl = resolveSafeUri(descriptionUri);
  if (!safeUrl) {
    return {
      metadata: null,
      verified: false,
      error: 'Untrusted or invalid metadata URI.',
    };
  }

  try {
    const res = await fetch(safeUrl, { cache: 'no-store' });
    if (!res.ok) {
      return {
        metadata: null,
        verified: false,
        error: `Metadata fetch failed (${res.status}).`,
      };
    }

    const rawBytes = new Uint8Array(await res.arrayBuffer());
    const computedHex = bytesToHex(await computeSha256Bytes(rawBytes));
    const expectedHex = bytesToHex(Uint8Array.from(expectedHashBytes));
    const hashMatches = computedHex === expectedHex;

    const json = JSON.parse(new TextDecoder().decode(rawBytes));
    const parsed = CollectibleMetadataSchema.safeParse(json);
    if (!parsed.success) {
      return {
        metadata: null,
        verified: false,
        error: 'Metadata JSON failed schema validation.',
      };
    }

    const safePhotos = parsed.data.photos
      .map((p) => resolveSafeUri(p))
      .filter((p): p is string => p !== null);

    return {
      metadata: { ...parsed.data, photos: safePhotos },
      verified: hashMatches,
      error: hashMatches ? undefined : 'SHA-256 hash mismatch — content tampered!',
    };
  } catch (err) {
    return {
      metadata: null,
      verified: false,
      error: err instanceof Error ? err.message : 'Failed to load metadata.',
    };
  }
}
