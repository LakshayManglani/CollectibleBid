import { NextResponse } from 'next/server';
import { bytesToHex, computeSha256Bytes } from '@auction/sdk';
import { CollectibleMetadataSchema } from '@/lib/metadata';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function pinBytesToPinata(
  jwt: string,
  bytes: Uint8Array,
  filename: string,
  mimeType: string,
): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const form = new FormData();
  form.append('file', new Blob([copy], { type: mimeType }), filename);

  const res = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt}` },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Pinata upload failed (${res.status}): ${body}`);
  }
  const data = (await res.json()) as { IpfsHash?: string };
  if (!data.IpfsHash) {
    throw new Error('Pinata response missing IpfsHash.');
  }
  return `ipfs://${data.IpfsHash}`;
}

export async function POST(req: Request) {
  try {
    const pinataJwt = process.env.PINATA_JWT;
    if (!pinataJwt) {
      return NextResponse.json(
        { error: 'PINATA_JWT is not configured on the server.' },
        { status: 500 },
      );
    }

    const formData = await req.formData();
    const files = formData.getAll('images').filter((v): v is File => v instanceof File);
    const rawMeta = formData.get('metadata');

    if (files.length === 0 || files.length > 6) {
      return NextResponse.json(
        { error: 'Upload between 1 and 6 collectible images.' },
        { status: 400 },
      );
    }
    if (typeof rawMeta !== 'string') {
      return NextResponse.json({ error: 'metadata JSON field is required.' }, { status: 400 });
    }

    const photoUris: string[] = [];
    for (const file of files) {
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        return NextResponse.json(
          { error: `Unsupported image type: ${file.type}` },
          { status: 400 },
        );
      }
      if (file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          { error: `Image ${file.name} exceeds 5 MB limit.` },
          { status: 400 },
        );
      }
      const buf = new Uint8Array(await file.arrayBuffer());
      const uri = await pinBytesToPinata(pinataJwt, buf, file.name, file.type);
      photoUris.push(uri);
    }

    const metaInput = JSON.parse(rawMeta) as Record<string, unknown>;
    const parsedMeta = CollectibleMetadataSchema.safeParse({
      ...metaInput,
      photos: photoUris,
    });
    if (!parsedMeta.success) {
      return NextResponse.json(
        { error: 'Invalid metadata fields.', details: parsedMeta.error.flatten() },
        { status: 400 },
      );
    }

    const canonicalJson = JSON.stringify(parsedMeta.data);
    const jsonBytes = new TextEncoder().encode(canonicalJson);
    const hashBytes = await computeSha256Bytes(jsonBytes);
    const descriptionHashHex = bytesToHex(hashBytes);
    const descriptionUri = await pinBytesToPinata(
      pinataJwt,
      jsonBytes,
      'metadata.json',
      'application/json',
    );

    if (new TextEncoder().encode(descriptionUri).length > 200) {
      return NextResponse.json(
        { error: 'Generated IPFS URI exceeds 200-byte on-chain limit.' },
        { status: 400 },
      );
    }

    return NextResponse.json({
      descriptionUri,
      descriptionHashHex,
      metadata: parsedMeta.data,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'IPFS upload failed.' },
      { status: 500 },
    );
  }
}
